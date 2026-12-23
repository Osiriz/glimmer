import { describe, expect, it } from "vitest";
import { maskedStack } from "./errorStack";

describe("maskedStack", () => {
  it("keeps the place in the script but not its folder", () => {
    const error = new Error("boom");
    error.stack = "Error: boom\n    at a (file:///C:/Users/some%20one/app/renderer.js:1:42)\n    at b";
    expect(maskedStack(error)).toBe("Error: boom\n    at a (renderer.js:1:42)\n    at b");
  });

  it("masks other paths", () => {
    expect(maskedStack("open 'C:\\Users\\someone\\a.png'")).not.toContain("someone");
  });

  it("uses the message without a stack", () => {
    const error = new Error("boom");
    delete error.stack;
    expect(maskedStack(error)).toBe("boom");
  });
});
