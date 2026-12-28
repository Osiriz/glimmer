import { describe, expect, it, vi } from "vitest";
import { BRIGHTNESS_MAX, DEFAULT_SETTINGS } from "../../../src/shared/settings";
import { loadSettings } from "./settingsFile";
import type { SettingsFs } from "./settingsFile";

const layout = { settingsFile: "/data/settings.json", settingsBackupFile: "/data/settings.json.bak" };

/**
 * A file system with the given files; a value that is an Error is thrown when the file is read.
 * @param files path → content or error
 * @returns the file system
 */
function filesystem(files: Record<string, string | Error>): SettingsFs {
  return {
    readFile: async (file) => {
      const content = files[file];
      if (content === undefined) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      if (content instanceof Error) throw content;
      return content;
    },
  };
}

/** @returns a logger that records */
const log = () => ({ info: vi.fn(), warn: vi.fn() });

describe("loadSettings", () => {
  it("reads the file leniently: valid fields stay, invalid ones fall back, the brightness is capped", async () => {
    const settings = await loadSettings({
      layout,
      fs: filesystem({
        [layout.settingsFile]: JSON.stringify({
          orientation: "landscape",
          brightness: 100,
          clockMinimal: "x",
        }),
      }),
      log: log(),
    });
    expect(settings.orientation).toBe("landscape");
    expect(settings.brightness).toBe(BRIGHTNESS_MAX);
    expect(settings.clockMinimal).toBe(DEFAULT_SETTINGS.clockMinimal);
  });

  it("names the invalid fields of the file and of the backup, but no value, and says nothing about a valid file", async () => {
    const content = JSON.stringify({ orientation: "landscape", clockMinimal: "secret", rssTheme: 5 });
    const main = log();
    await loadSettings({ layout, fs: filesystem({ [layout.settingsFile]: content }), log: main });
    expect(main.warn).toHaveBeenCalledTimes(1);
    const text = String(main.warn.mock.calls[0]?.[0]);
    expect(text).toContain("clockMinimal");
    expect(text).toContain("rssTheme");
    expect(text).not.toContain("orientation");
    expect(text).not.toContain("secret");

    const backup = log();
    const files = { [layout.settingsFile]: "{ broken", [layout.settingsBackupFile]: content };
    await loadSettings({ layout, fs: filesystem(files), log: backup });
    expect(backup.warn).toHaveBeenCalledTimes(2);
    expect(backup.warn).toHaveBeenLastCalledWith(expect.stringContaining("clockMinimal"));

    const valid = log();
    const fine = JSON.stringify({ schemaVersion: 1, ...DEFAULT_SETTINGS });
    await loadSettings({ layout, fs: filesystem({ [layout.settingsFile]: fine }), log: valid });
    expect(valid.warn).not.toHaveBeenCalled();
  });

  it("keeps the options the server cannot offer off, whatever the file says", async () => {
    const settings = await loadSettings({
      layout,
      fs: filesystem({
        [layout.settingsFile]: JSON.stringify({ appUseWindowColors: true, mediaplayerPriority: true }),
      }),
      log: log(),
    });
    expect(settings.appUseWindowColors).toBe(false);
    expect(settings.mediaplayerPriority).toBe(false);
  });

  it("starts with the defaults when there is no file yet", async () => {
    const logger = log();
    expect(await loadSettings({ layout, fs: filesystem({}), log: logger })).toEqual(DEFAULT_SETTINGS);
    expect(logger.info).toHaveBeenCalledTimes(1);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it.each([
    ["no valid JSON", "{ broken"],
    ["no JSON object", "[1, 2]"],
    ["unreadable", Object.assign(new Error("EACCES"), { code: "EACCES" })],
  ])("falls back to the backup when the file is %s", async (_name, content) => {
    const logger = log();
    const settings = await loadSettings({
      layout,
      fs: filesystem({
        [layout.settingsFile]: content,
        [layout.settingsBackupFile]: '{"orientation":"landscape"}',
      }),
      log: logger,
    });
    expect(settings.orientation).toBe("landscape");
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("tells the three ways a file can be broken apart, with a reason each", async () => {
    const warnings: string[] = [];
    for (const content of [Object.assign(new Error("EACCES"), { code: "EACCES" }), "{ broken", "[1, 2]"]) {
      const logger = log();
      await loadSettings({ layout, fs: filesystem({ [layout.settingsFile]: content }), log: logger });
      warnings.push(String(logger.warn.mock.calls[0]?.[0]));
    }
    expect(new Set(warnings).size).toBe(3);
    for (const text of warnings) {
      expect(text).not.toContain("undefined");
      expect(text).not.toContain("()");
    }
  });

  it("says that it starts from the defaults, for a missing file and for a broken backup", async () => {
    const missing = log();
    await loadSettings({ layout, fs: filesystem({}), log: missing });
    expect(String(missing.info.mock.calls[0]?.[0])).not.toBe("");
    const broken = log();
    await loadSettings({
      layout,
      fs: filesystem({ [layout.settingsFile]: "{ broken", [layout.settingsBackupFile]: "{ broken" }),
      log: broken,
    });
    expect(broken.warn).toHaveBeenCalledTimes(2);
    expect(String(broken.warn.mock.calls[1]?.[0])).not.toBe("");
    expect(broken.warn.mock.calls[1]?.[0]).not.toBe(broken.warn.mock.calls[0]?.[0]);
  });

  it("does not crash when reading fails with something that is no error", async () => {
    const logger = log();
    const fs: SettingsFs = {
      readFile: async (file) => {
        if (file === layout.settingsFile) {
          // eslint-disable-next-line @typescript-eslint/only-throw-error
          throw null;
        }
        return '{"orientation":"landscape"}';
      },
    };
    const settings = await loadSettings({ layout, fs, log: logger });
    expect(settings.orientation).toBe("landscape");
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("falls back to the defaults when the backup cannot be used either", async () => {
    const logger = log();
    const unreadable = new Error("no code");
    const settings = await loadSettings({
      layout,
      fs: filesystem({ [layout.settingsFile]: unreadable, [layout.settingsBackupFile]: "null" }),
      log: logger,
    });
    expect(settings).toEqual(DEFAULT_SETTINGS);
    expect(logger.warn).toHaveBeenCalledTimes(2);
    expect(
      await loadSettings({ layout, fs: filesystem({ [layout.settingsFile]: "1" }), log: log() }),
    ).toEqual(DEFAULT_SETTINGS);
  });
});
