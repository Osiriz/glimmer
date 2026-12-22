import { describe, expect, it } from "vitest";
import { ipcErrorMessage } from "./ipcErrors";

describe("ipcErrorMessage", () => {
  it("strips the wrapper Electron puts around an error thrown in the main process", () => {
    const wrapped = new Error("Error invoking remote method 'steam:start': Error: No API key is stored.");
    expect(ipcErrorMessage(wrapped)).toBe("No API key is stored.");
  });

  it("strips the wrapper when the inner error has no 'Error: ' prefix", () => {
    expect(ipcErrorMessage(new Error("Error invoking remote method 'x:y': boom"))).toBe("boom");
  });

  it("leaves other messages alone", () => {
    expect(ipcErrorMessage(new Error("plain"))).toBe("plain");
  });

  it("accepts values that are no errors", () => {
    expect(ipcErrorMessage("text")).toBe("text");
    expect(ipcErrorMessage(42)).toBe("42");
  });
});

describe("ipcErrorMessage anchor", () => {
  it("strips the wrapper only at the start of the message", () => {
    const message = "Failed: Error invoking remote method 'x:y': boom";
    expect(ipcErrorMessage(new Error(message))).toBe(message);
  });
});
