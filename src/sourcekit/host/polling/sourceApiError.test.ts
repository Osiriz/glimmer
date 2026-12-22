import { describe, expect, it } from "vitest";
import { SourceApiError } from "./sourceApiError";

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
});
