import { describe, expect, it } from "vitest";
import { AppSettingsSchema, DEFAULT_SETTINGS } from "../../../src/shared/settings";
import { UNAVAILABLE_OPTIONS, unavailableOptionNames, withUnavailableOptions } from "./unavailableOptions";

describe("unavailable options", () => {
  it("names real settings, each with a reason code", () => {
    for (const name of unavailableOptionNames()) {
      expect(Object.keys(AppSettingsSchema.shape)).toContain(name);
      expect(UNAVAILABLE_OPTIONS[name].reason).toMatch(/^[a-zA-Z]+$/);
    }
  });

  it("puts the fixed value back, whatever the settings say", () => {
    const turnedOn = { ...DEFAULT_SETTINGS, appUseWindowColors: true, mediaplayerPriority: true };
    expect(withUnavailableOptions(turnedOn)).toEqual(DEFAULT_SETTINGS);
  });
});
