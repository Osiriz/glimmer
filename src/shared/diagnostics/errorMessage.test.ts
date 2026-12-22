import { describe, expect, it } from "vitest";
import { errorMessage } from "./errorMessage";

describe("errorMessage", () => {
  it("is the message of an error, without its name", () => {
    expect(errorMessage(new TypeError("broken"))).toBe("broken");
  });

  it("is the text of anything else that was thrown", () => {
    expect(errorMessage("plain")).toBe("plain");
    expect(errorMessage(undefined)).toBe("undefined");
    expect(errorMessage(404)).toBe("404");
  });
});
