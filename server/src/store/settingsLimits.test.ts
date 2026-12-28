import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../../src/shared/settings";
import { SERVER_LIMITS } from "./settingsLimits";

describe("what the server offers", () => {
  it.each([
    ["screenMode", "mediaplayer"],
    ["screenMode", "test"],
    ["appUseWindowColors", true],
    ["mediaplayerPriority", true],
  ] as const)("does not include %s = %j", (key, value) => {
    expect(SERVER_LIMITS.accepts(key, value)).toBe(false);
  });

  it.each([
    ["screenMode", "rss"],
    ["screenMode", "customapi:main"],
    ["appUseWindowColors", false],
    ["brightness", 20],
  ] as const)("includes %s = %j", (key, value) => {
    expect(SERVER_LIMITS.accepts(key, value)).toBe(true);
  });

  it("turns off what a file edited by hand turns on", () => {
    const saved = {
      ...DEFAULT_SETTINGS,
      brightness: 20,
      appUseWindowColors: true,
      mediaplayerPriority: true,
    };
    expect(SERVER_LIMITS.adjust(saved)).toEqual({ ...DEFAULT_SETTINGS, brightness: 20 });
  });
});
