import { describe, expect, it } from "vitest";
import {
  classifySerialError,
  UnsupportedDisplayError,
  UsbOpenError,
  connectFailureOf,
  PortOpenError,
  TransientWriteError,
  FatalSerialError,
  isPortChooserDismissed,
  causeKey,
  NoAnswerError,
  UnrecognisedDisplayError,
  RefusedError,
} from "./serialErrors";

function namedError(name: string, message: string): Error {
  return Object.assign(new Error(message), { name });
}

describe("classifySerialError", () => {
  it("NetworkError is fatal (USB unplug)", () => {
    expect(classifySerialError(namedError("NetworkError", "device not functioning"))).toBeInstanceOf(
      FatalSerialError,
    );
  });

  it("InvalidStateError is fatal (port closed)", () => {
    expect(classifySerialError(namedError("InvalidStateError", "port is already closed"))).toBeInstanceOf(
      FatalSerialError,
    );
  });

  it("generic errors are transient (driver hiccup)", () => {
    expect(classifySerialError(new Error("write timeout"))).toBeInstanceOf(TransientWriteError);
  });

  it("matches networkerror text for non-DOM errors", () => {
    expect(classifySerialError(new Error("networkerror while writing"))).toBeInstanceOf(FatalSerialError);
  });

  it("passes already-classified errors through unchanged", () => {
    expect(classifySerialError(new FatalSerialError("x"))).toBeInstanceOf(FatalSerialError);
    expect(classifySerialError(new TransientWriteError("x"))).toBeInstanceOf(TransientWriteError);
  });

  it("closedByUs overrides everything (clean disconnect is not retryable)", () => {
    expect(classifySerialError(new Error("x"), { closedByUs: true })).toBeInstanceOf(FatalSerialError);
  });

  it("classifies non-Error payloads as transient", () => {
    expect(classifySerialError("boom")).toBeInstanceOf(TransientWriteError);
    expect(classifySerialError(42)).toBeInstanceOf(TransientWriteError);
  });
});

describe("isPortChooserDismissed", () => {
  it("recognizes chooser cancellation (NotFoundError)", () => {
    expect(isPortChooserDismissed(namedError("NotFoundError", "No port selected by the user"))).toBe(true);
  });

  it("recognizes missing user gesture (SecurityError)", () => {
    expect(isPortChooserDismissed(namedError("SecurityError", "Must be handling a user gesture"))).toBe(true);
  });

  it("does NOT treat real link failures as dismissals", () => {
    expect(isPortChooserDismissed(namedError("NetworkError", "device gone"))).toBe(false);
    expect(isPortChooserDismissed(new Error("boom"))).toBe(false);
    expect(isPortChooserDismissed("boom")).toBe(false);
  });

  it("recognizes plain objects carrying a name property", () => {
    expect(isPortChooserDismissed({ name: "NotFoundError" })).toBe(true);
    expect(isPortChooserDismissed({ name: "SecurityError" })).toBe(true);
    expect(isPortChooserDismissed({ name: "NetworkError" })).toBe(false);
    expect(isPortChooserDismissed(null)).toBe(false);
  });
});

describe("connectFailureOf", () => {
  it("sorts a failure by what the user can do", () => {
    expect(connectFailureOf(new PortOpenError(namedError("NetworkError", "Failed to open")))).toBe(
      "portUnavailable",
    );
    expect(connectFailureOf(new FatalSerialError("timed out"))).toBe("notResponding");
    expect(connectFailureOf(new UnsupportedDisplayError())).toBe("unsupported");
    expect(connectFailureOf(new UsbOpenError(new Error("denied")))).toBe("usbUnavailable");
    expect(connectFailureOf(new Error("boom"))).toBe("other");
  });
});

describe("error classes", () => {
  it("keep the kind of a Web Serial error in the text and the error as the cause", () => {
    const cause = namedError("NetworkError", "The device has been lost.");
    for (const error of [
      new TransientWriteError(cause),
      new FatalSerialError(cause),
      new PortOpenError(cause),
    ]) {
      expect(error.message).toContain("NetworkError: The device has been lost.");
      expect(error.cause).toBe(cause);
    }
  });

  it("carry a stable name and the cause of the failure", () => {
    const transient = new TransientWriteError(new Error("device busy"));
    const fatal = new FatalSerialError("usb gone");
    expect(transient.name).toBe("TransientWriteError");
    expect(new UnsupportedDisplayError().name).toBe("UnsupportedDisplayError");
    expect(fatal.name).toBe("FatalSerialError");
    expect(transient.message).toContain("device busy");
    expect(fatal.message).toContain("usb gone");
    expect(new PortOpenError("busy").name).toBe("PortOpenError");
    const text = new TransientWriteError("plain text");
    expect(text.message).toContain("plain text");
    // The kind is only there when it says something.
    expect(transient.message).not.toContain("Error: ");
    expect(text.message).not.toContain("undefined");
  });

  it("are passed through as the same object when classified again", () => {
    const transient = new TransientWriteError("x");
    const fatal = new FatalSerialError("x");
    expect(classifySerialError(transient)).toBe(transient);
    expect(classifySerialError(fatal)).toBe(fatal);
  });
});

describe("NoAnswerError and causeKey", () => {
  it("tells no answer and an unexpected one apart", () => {
    expect(new NoAnswerError().message).toContain("no answer");
    expect(new NoAnswerError("01 02").message).toContain("unexpected answer to HELLO (01 02)");
    expect(new NoAnswerError("01 02").reply).toBe("01 02");
  });

  it("counts unexpected answers with other bytes as one cause", () => {
    expect(causeKey(new NoAnswerError("01"))).toBe(causeKey(new NoAnswerError("02")));
    expect(causeKey(new NoAnswerError("01"))).not.toBe(causeKey(new NoAnswerError()));
    expect(causeKey(new Error("busy"))).toBe("Error: busy");
  });
});

describe("UnrecognisedDisplayError", () => {
  it("is a failure of its own and one cause, with or without a reply", () => {
    const asked = new UnrecognisedDisplayError("da db");
    expect(connectFailureOf(asked)).toBe("unrecognised");
    expect(connectFailureOf(new UnsupportedDisplayError())).toBe("unsupported");
    expect(causeKey(asked)).toBe(causeKey(new UnrecognisedDisplayError()));
    expect(asked.message).toContain("da db");
  });
});

describe("RefusedError", () => {
  it("is notResponding and one cause, with or without an excerpt", () => {
    const refused = new RefusedError('"1 500"');
    expect(connectFailureOf(refused)).toBe("notResponding");
    expect(causeKey(refused)).toBe(causeKey(new RefusedError()));
    expect(refused.message).toContain("1 500");
    expect(new RefusedError().message).toContain("without saying why");
  });
});

describe("the names and causes of the display errors", () => {
  it("are stable codes, and a USB error keeps its cause", () => {
    const cause = new Error("busy");
    const usb = new UsbOpenError(cause);
    expect(usb.cause).toBe(cause);
    expect(usb.name).toBe("UsbOpenError");
    expect(usb.message).toContain("busy");
    expect(new NoAnswerError().name).toBe("NoAnswerError");
    expect(new UnrecognisedDisplayError().name).toBe("UnrecognisedDisplayError");
    expect(new RefusedError().name).toBe("RefusedError");
  });

  it("tells a silent panel from one that answers with something else", () => {
    expect(causeKey(new NoAnswerError())).not.toBe(causeKey(new NoAnswerError("ab")));
    expect(causeKey(new NoAnswerError("cd"))).toBe(causeKey(new NoAnswerError("ab")));
    expect(causeKey(new NoAnswerError())).toContain("no answer");
    expect(causeKey(new NoAnswerError("ab"))).toContain("unexpected answer");
  });

  it("shows only a reply that there is", () => {
    expect(new UnrecognisedDisplayError("abcd").message).toContain("abcd");
    expect(new UnrecognisedDisplayError().message).not.toContain("Stryker");
    expect(new UnrecognisedDisplayError().message).not.toContain("unexpected");
  });
});
