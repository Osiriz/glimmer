import { describe, expect, it } from "vitest";
import { thrownMessage } from "../testUtils";
import { mustGet } from "./dom";

class FakeElement {
  readonly tag: string = "fake";
}
class FakeButton extends FakeElement {
  readonly kind = "button";
}
class FakeInput extends FakeElement {
  readonly kind = "input";
}

function root(elements: Record<string, unknown>): { getElementById(id: string): unknown } {
  return { getElementById: (id: string) => elements[id] ?? null };
}

describe("mustGet", () => {
  it("returns the element when id and type match", () => {
    const button = new FakeButton();
    expect(mustGet("ok", FakeButton, root({ ok: button }))).toBe(button);
  });

  it("accepts subclasses of the expected type", () => {
    const button = new FakeButton();
    expect(mustGet("ok", FakeElement, root({ ok: button }))).toBe(button);
  });

  it("throws with the id when the element is missing", () => {
    const message = thrownMessage(() => mustGet("missing", FakeButton, root({})));
    expect(message).toContain("#missing");
    // A missing element does not blame the type.
    expect(message).not.toContain("FakeButton");
  });

  it("throws when the element has a different type", () => {
    const message = thrownMessage(() => mustGet("field", FakeButton, root({ field: new FakeInput() })));
    expect(message).toContain("#field");
    expect(message).toContain("FakeButton");
  });

  it("treats an undefined lookup result like a missing element", () => {
    const missing = thrownMessage(() => mustGet("x", FakeButton, root({})));
    const undef = thrownMessage(() => mustGet("x", FakeButton, { getElementById: () => undefined }));
    expect(undef).toBe(missing);
  });
});
