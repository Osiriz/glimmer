import { describe, expect, it } from "vitest";
import {
  DEFAULT_STARTUP_CONFIG,
  parseStartupConfig,
  serializeStartupConfig,
  STARTUP_CONFIG_MAX_CHARS,
} from "./startupConfig";

describe("parseStartupConfig", () => {
  it("reads a valid file", () => {
    expect(parseStartupConfig('{"softwareRendering": true}')).toEqual({
      softwareRendering: true,
      language: "system",
      updateCheck: true,
      settingsMoved: false,
      settingsInFile: false,
    });
    expect(parseStartupConfig('{"softwareRendering": false, "language": "de"}')).toEqual({
      softwareRendering: false,
      language: "de",
      updateCheck: true,
      settingsMoved: false,
      settingsInFile: false,
    });
  });

  it.each([
    ["empty", ""],
    ["no JSON", "softwareRendering=true"],
    ["not an object", "true"],
    ["null", "null"],
    ["a missing key", "{}"],
    ["a string instead of a boolean", '{"softwareRendering": "true"}'],
    ["a number instead of a boolean", '{"softwareRendering": 1}'],
    ["oversized", `{"softwareRendering": true, "x": "${"a".repeat(STARTUP_CONFIG_MAX_CHARS)}"}`],
  ])("falls back to hardware rendering for a file that is %s", (_name, text) => {
    expect(parseStartupConfig(text)).toEqual(DEFAULT_STARTUP_CONFIG);
  });

  it("ignores unknown keys", () => {
    expect(parseStartupConfig('{"softwareRendering": true, "other": 1}')).toEqual({
      softwareRendering: true,
      language: "system",
      updateCheck: true,
      settingsMoved: false,
      settingsInFile: false,
    });
  });

  it("keeps the rest of the file when the language is missing or not one of ours", () => {
    expect(parseStartupConfig('{"softwareRendering": true, "language": "it"}')).toEqual({
      softwareRendering: true,
      language: "system",
      updateCheck: true,
      settingsMoved: false,
      settingsInFile: false,
    });
  });

  it("looks for updates unless the file says no", () => {
    expect(parseStartupConfig('{"softwareRendering": true, "updateCheck": false}').updateCheck).toBe(false);
    expect(parseStartupConfig('{"softwareRendering": true, "updateCheck": "no"}').updateCheck).toBe(true);
  });

  it.each(["settingsMoved", "settingsInFile"] as const)(
    "only takes %s for done when the file says so",
    (key) => {
      expect(parseStartupConfig(`{"softwareRendering": true, "${key}": true}`)[key]).toBe(true);
      expect(parseStartupConfig(`{"softwareRendering": true, "${key}": 1}`)[key]).toBe(false);
    },
  );

  it("does not start in software rendering by default", () => {
    expect(DEFAULT_STARTUP_CONFIG.softwareRendering).toBe(false);
  });
});

describe("serializeStartupConfig", () => {
  it("round-trips through parseStartupConfig", () => {
    for (const softwareRendering of [true, false]) {
      const config = {
        softwareRendering,
        language: "en" as const,
        updateCheck: !softwareRendering,
        settingsMoved: softwareRendering,
        settingsInFile: !softwareRendering,
      };
      expect(parseStartupConfig(serializeStartupConfig(config))).toEqual(config);
    }
  });
});

describe("parseStartupConfig size limit", () => {
  it("accepts a file of exactly the limit and refuses one character more", () => {
    const head = '{"softwareRendering": true, "x": "';
    const tail = '"}';
    const fill = (length: number): string => head + "a".repeat(length - head.length - tail.length) + tail;
    const exact = fill(STARTUP_CONFIG_MAX_CHARS);
    expect(exact.length).toBe(STARTUP_CONFIG_MAX_CHARS);
    expect(parseStartupConfig(exact)).toEqual({
      softwareRendering: true,
      language: "system",
      updateCheck: true,
      settingsMoved: false,
      settingsInFile: false,
    });
    expect(parseStartupConfig(fill(STARTUP_CONFIG_MAX_CHARS + 1))).toEqual(DEFAULT_STARTUP_CONFIG);
  });
});
