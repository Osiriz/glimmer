import { describe, expect, it } from "vitest";
import { describeDuration } from "./duration";

describe("describeDuration", () => {
  it.each([
    [-5000, "0 s"],
    [119_000, "119 s"],
    [120_000, "2 min"],
    [119 * 60_000, "119 min"],
    [120 * 60_000, "2 h"],
    [9 * 3_600_000, "9 h"],
  ])("%i ms", (ms, text) => {
    expect(describeDuration(ms)).toBe(text);
  });
});
