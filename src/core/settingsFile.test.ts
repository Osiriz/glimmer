import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BRIGHTNESS_MAX, DEFAULT_SETTINGS } from "../shared/settings";
import { loadSettings, readSettingsFile, settingsFiles } from "./settingsFile";
import type { SettingsFs } from "./settingsFile";

const PATHS = { settingsFile: "/data/settings.json", settingsBackupFile: "/data/settings.json.bak" };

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

/** What a new installation starts with. */
const NEW = { settings: DEFAULT_SETTINGS, complete: false, kept: [], unread: false };

/** @returns a logger that records */
const log = () => ({ info: vi.fn(), warn: vi.fn() });

// A file that cannot be read is tried again after a moment (lockedFile.ts): here at once.
beforeEach(() => void vi.stubGlobal("setTimeout", (run: () => void) => queueMicrotask(run)));
afterEach(() => void vi.unstubAllGlobals());

it("puts both files into the data folder", () => {
  const files = Object.values(settingsFiles(path.join("some", "folder")));
  expect(new Set(files).size).toBe(2);
  for (const file of files) expect(path.dirname(file)).toBe(path.join("some", "folder"));
});

describe("loadSettings", () => {
  it("reads the file leniently: valid fields stay, invalid ones fall back, the brightness is capped", async () => {
    const { settings } = await loadSettings({
      files: PATHS,
      fs: filesystem({
        [PATHS.settingsFile]: JSON.stringify({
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
    await loadSettings({ files: PATHS, fs: filesystem({ [PATHS.settingsFile]: content }), log: main });
    expect(main.warn).toHaveBeenCalledTimes(1);
    const text = String(main.warn.mock.calls[0]?.[0]);
    expect(text).toContain("clockMinimal");
    expect(text).toContain("rssTheme");
    expect(text).not.toContain("orientation");
    expect(text).not.toContain("secret");

    const backup = log();
    const contents = { [PATHS.settingsFile]: "{ broken", [PATHS.settingsBackupFile]: content };
    await loadSettings({ files: PATHS, fs: filesystem(contents), log: backup });
    expect(backup.warn).toHaveBeenCalledTimes(2);
    expect(backup.warn).toHaveBeenLastCalledWith(expect.stringContaining("clockMinimal"));

    const valid = log();
    const fine = JSON.stringify({ schemaVersion: 1, ...DEFAULT_SETTINGS });
    await loadSettings({ files: PATHS, fs: filesystem({ [PATHS.settingsFile]: fine }), log: valid });
    expect(valid.warn).not.toHaveBeenCalled();
  });

  it("lets a variant change what it cannot offer, whatever the file says", async () => {
    const { settings } = await loadSettings({
      files: PATHS,
      fs: filesystem({ [PATHS.settingsFile]: '{"brightness":20,"galleryCover":true}' }),
      limits: { accepts: () => true, adjust: (saved) => ({ ...saved, galleryCover: false }) },
      log: log(),
    });
    expect(settings).toEqual({ ...DEFAULT_SETTINGS, brightness: 20 });
  });

  it("tells whether the app was set up before", async () => {
    for (const [saved, complete] of [
      [DEFAULT_SETTINGS, true],
      [{ brightness: 20 }, false],
    ] as const) {
      const fs = filesystem({ [PATHS.settingsFile]: JSON.stringify(saved) });
      expect((await loadSettings({ files: PATHS, fs, log: log() })).complete).toBe(complete);
    }
  });

  it("waits a moment for a file that another program holds", async () => {
    const locked = Object.assign(new Error("EBUSY"), { code: "EBUSY" });
    const readFile = vi
      .fn(() => Promise.resolve('{"orientation":"landscape"}'))
      .mockRejectedValueOnce(locked)
      .mockRejectedValueOnce(locked);
    const logger = log();
    const { settings } = await loadSettings({ files: PATHS, fs: { readFile }, log: logger });
    expect(settings.orientation).toBe("landscape");
    expect(readFile).toHaveBeenCalledTimes(3);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("starts with the defaults when there is no file yet", async () => {
    const logger = log();
    expect(await loadSettings({ files: PATHS, fs: filesystem({}), log: logger })).toEqual(NEW);
    expect(logger.info).toHaveBeenCalledTimes(1);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it.each([
    ["no valid JSON", "{ broken"],
    ["no JSON object", "[1, 2]"],
    ["only a number", "5"],
    ["missing", undefined],
    ["unreadable", Object.assign(new Error("EACCES"), { code: "EACCES" })],
  ])("falls back to the backup when the file is %s", async (name, content) => {
    const logger = log();
    const { settings, unread } = await loadSettings({
      files: PATHS,
      fs: filesystem({
        ...(content === undefined ? {} : { [PATHS.settingsFile]: content }),
        [PATHS.settingsBackupFile]: '{"orientation":"landscape"}',
      }),
      log: logger,
    });
    expect(settings.orientation).toBe("landscape");
    // Only such a file still holds something that is newer than the backup.
    expect(unread).toBe(name === "unreadable");
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("tells the three ways a file can be broken apart, with a reason each", async () => {
    const warnings: string[] = [];
    for (const content of [Object.assign(new Error("EACCES"), { code: "EACCES" }), "{ broken", "[1, 2]"]) {
      const logger = log();
      await loadSettings({ files: PATHS, fs: filesystem({ [PATHS.settingsFile]: content }), log: logger });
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
    await loadSettings({ files: PATHS, fs: filesystem({}), log: missing });
    expect(String(missing.info.mock.calls[0]?.[0])).not.toBe("");
    const broken = log();
    await loadSettings({
      files: PATHS,
      fs: filesystem({ [PATHS.settingsFile]: "{ broken", [PATHS.settingsBackupFile]: "{ broken" }),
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
        if (file === PATHS.settingsFile) {
          // eslint-disable-next-line @typescript-eslint/only-throw-error
          throw null;
        }
        return '{"orientation":"landscape"}';
      },
    };
    const { settings } = await loadSettings({ files: PATHS, fs, log: logger });
    expect(settings.orientation).toBe("landscape");
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("falls back to the defaults when the backup cannot be used either", async () => {
    const logger = log();
    const unreadable = new Error("no code");
    const { settings, unread } = await loadSettings({
      files: PATHS,
      fs: filesystem({ [PATHS.settingsFile]: unreadable, [PATHS.settingsBackupFile]: "null" }),
      log: logger,
    });
    expect({ settings, unread }).toEqual({ settings: DEFAULT_SETTINGS, unread: true });
    expect(logger.warn).toHaveBeenCalledTimes(2);
    expect(
      await loadSettings({ files: PATHS, fs: filesystem({ [PATHS.settingsFile]: "1" }), log: log() }),
    ).toEqual(NEW);
  });
});

it.each(["{ broken", "null", "5", "[1, 2]"])(
  "calls a file with %s broken, with a reason",
  async (content) => {
    const result = await readSettingsFile(PATHS.settingsFile, filesystem({ [PATHS.settingsFile]: content }));
    expect(result).toEqual({ kind: "broken", reason: expect.stringMatching(/JSON/) });
  },
);
