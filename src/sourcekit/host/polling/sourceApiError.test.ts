import { describe, expect, it } from "vitest";
import { describeFailure, SourceApiError } from "./sourceApiError";

describe("SourceApiError", () => {
  it("names what failed, the kind and the status", () => {
    const error = new SourceApiError("Unraid request", "server", 503);
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ name: "SourceApiError", kind: "server", status: 503 });
    expect(error.message).toBe("Unraid request failed (server 503)");
  });

  it("leaves out a status that does not exist", () => {
    expect(new SourceApiError("Feed request", "network", 0).message).toBe("Feed request failed (network)");
  });

  it("keeps the cause code", () => {
    const error = new SourceApiError("Feed request", "network", 0, "ECONNREFUSED");
    expect(error.causeCode).toBe("ECONNREFUSED");
    expect(error.message).toBe("Feed request failed (network ECONNREFUSED)");
    expect(new SourceApiError("Feed request", "network", 0).causeCode).toBeNull();
    expect(describeFailure("shape", 200, "at top (invalid_type)")).toBe("shape 200 at top (invalid_type)");
  });
});
