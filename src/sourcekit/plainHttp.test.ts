import { describe, expect, it } from "vitest";
import { isPlainHttpToOtherHost } from "./plainHttp";

describe("isPlainHttpToOtherHost", () => {
  it("is true for plain http to another host", () => {
    for (const origin of ["http://tower.local", "http://192.168.1.10:8080", "http://[fd00::1]"]) {
      expect(isPlainHttpToOtherHost(origin)).toBe(true);
    }
  });

  it("is false for https and for this PC", () => {
    for (const origin of [
      "https://tower.local",
      "http://localhost:8085",
      "http://127.0.0.1",
      "http://[::1]:8080",
    ]) {
      expect(isPlainHttpToOtherHost(origin)).toBe(false);
    }
  });

  it("is false for no or unusable address", () => {
    expect(isPlainHttpToOtherHost(null)).toBe(false);
    expect(isPlainHttpToOtherHost("")).toBe(false);
    expect(isPlainHttpToOtherHost("not a url")).toBe(false);
  });
});
