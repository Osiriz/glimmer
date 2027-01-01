import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BRIGHTNESS_MAX, DEFAULT_SETTINGS } from "../shared/settings";
import type { AppSettings } from "../shared/settings";
import { loadSettings, SETTINGS_SCHEMA_VERSION } from "./settingsFile";
import type { SettingsWriteFs } from "./settingsFile";
import { SettingsStore } from "./settingsStore";

/**
 * An own card.
 * @param id its id
 * @param title its name
 * @returns the card, with one value
 */
function card(id: string, title: string): AppSettings["customapiCards"][number] {
  return {
    id,
    setup: {
      title,
      intervalS: 30,
      cards: [
        {
          type: "values",
          title: "",
          fields: [{ label: "Power", path: [{ step: "key", key: "power" }], display: { kind: "text" } }],
        },
      ],
    },
    hue: 1,
    hue2: 2,
    theme: "dark",
    useAppColors: true,
    roundSection: 0,
  };
}

const PATHS = { settingsFile: "/data/settings.json", settingsBackupFile: "/data/settings.json.bak" };

/**
 * An in-memory file system that records the order of its calls.
 * @param failOn the call that fails ("read", "open", "write", "sync", "copy", "rename"), if any
 * @returns the files, the calls and the file system
 */
function memoryFs(failOn?: string) {
  const files = new Map<string, string>();
  const calls: string[] = [];
  const flags: string[] = [];
  const fs: SettingsWriteFs = {
    readFile: async (file) => {
      if (failOn === "read") throw Object.assign(new Error("EBUSY"), { code: "EBUSY" });
      const content = files.get(file);
      if (content === undefined) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      return content;
    },
    open: async (file, openFlags, mode) => {
      flags.push(openFlags);
      calls.push(`open ${file} ${mode.toString(8)}`);
      if (failOn === "open") throw Object.assign(new Error("EACCES"), { code: "EACCES" });
      let content = "";
      return {
        writeFile: async (data) => {
          if (failOn === "write") throw new Error("ENOSPC");
          content = data;
        },
        sync: async () => {
          calls.push("sync");
          if (failOn === "sync") throw new Error("EIO");
        },
        close: async () => {
          calls.push("close");
          files.set(file, content);
        },
      };
    },
    copyFile: async (from, to) => {
      calls.push(`copy ${from}`);
      if (failOn === "copy") throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" });
      files.set(to, files.get(from) ?? "");
    },
    rename: async (from, to) => {
      calls.push(`rename ${to}`);
      if (failOn === "rename") throw new Error("EXDEV");
      files.set(to, files.get(from) ?? "");
      files.delete(from);
    },
  };
  return { files, calls, flags, fs };
}

/**
 * A store over a memory file system.
 * @param failOn the call that fails
 * @param unread whether the file could not be read at the start
 * @returns the store and its parts
 */
function setup(failOn?: string, unread = false) {
  const memory = memoryFs(failOn);
  const log = { warn: vi.fn() };
  const store = new SettingsStore({
    initial: { settings: DEFAULT_SETTINGS, kept: [], unread },
    files: PATHS,
    fs: memory.fs,
    log,
    now: () => SERVER_NOW,
  });
  return { store, log, ...memory };
}

/** The time on the server's clock in these tests. */
const SERVER_NOW = 1_800_000_000_000;

// A locked file is tried again after a moment (lockedFile.ts): here at once.
beforeEach(() => void vi.stubGlobal("setTimeout", (run: () => void) => queueMicrotask(run)));
afterEach(() => void vi.unstubAllGlobals());

describe("the own cards", () => {
  const solar = card("main", "Solar");
  const heating = card("00000001", "Heating");

  it("stay in the file as they are when this version cannot read them, until they are deleted", async () => {
    const newer = { ...solar, id: "0000000a", setup: { title: "Garden", newer: [1, { x: 2 }] } };
    const memory = memoryFs();
    const saved = {
      ...DEFAULT_SETTINGS,
      customapiCards: [newer, solar],
      switcherOrder: ["customapi:0000000a", "clock"],
      screenMode: "customapi:0000000a",
    };
    memory.files.set(PATHS.settingsFile, JSON.stringify(saved));
    const log = { info: vi.fn(), warn: vi.fn() };
    const { fs } = memory;
    const initial = await loadSettings({ files: PATHS, fs, log });
    expect(initial.settings).toMatchObject({
      customapiCards: [solar],
      switcherOrder: ["clock"],
      screenMode: "clock",
    });
    // Nobody has to set the app up again, and the log names no card.
    expect(initial.complete).toBe(true);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn.mock.calls[0]![0]).not.toMatch(/Garden|0000000a|customapiCards/);

    const store = new SettingsStore({ initial, files: PATHS, fs, log, now: Date.now });
    const onDisk = () => JSON.parse(memory.files.get(PATHS.settingsFile)!) as object;
    await store.update({ customapiCards: [solar, heating], switcherOrder: ["clock", "rss"] });
    expect(onDisk()).toMatchObject({
      customapiCards: [newer, solar, heating],
      switcherOrder: ["customapi:0000000a", "clock", "rss"],
    });
    expect(store.kept()).toMatchObject([{ id: "0000000a", name: "Garden" }]);

    void store.update({ brightness: 20 });
    expect(await store.dropKept("0000000a")).toBe(true);
    expect(store.kept()).toEqual([]);
    expect(onDisk()).toMatchObject({
      customapiCards: [solar, heating],
      switcherOrder: ["clock", "rss"],
      brightness: 20,
    });
  });

  it("are still there when the file could not be written without them", async () => {
    const { fs } = memoryFs("open");
    const kept = [{ id: "0000000a", name: "", value: {}, place: 0, turn: null }];
    const log = { warn: vi.fn() };
    const initial = { settings: DEFAULT_SETTINGS, kept };
    const store = new SettingsStore({ initial, files: PATHS, fs, log, now: Date.now });
    expect(await store.dropKept("0000000a")).toBe(false);
    expect(store.kept()).toBe(kept);
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it("can be chosen only while they are there", async () => {
    const { store } = setup();
    const refused = { ok: false, reason: "invalid", invalid: ["screenMode"] };
    expect(await store.update({ screenMode: "customapi:main" })).toEqual(refused);
    expect(await store.update({ customapiCards: [solar], screenMode: "customapi:main" })).toMatchObject({
      ok: true,
      changed: expect.arrayContaining(["customapiCards", "screenMode"]),
    });
  });

  it("leave the selection and the rotation when they are deleted", async () => {
    const { store } = setup();
    await store.update({
      customapiCards: [solar, heating],
      screenMode: "customapi:main",
      switcherOrder: ["customapi:main", "rss", "customapi:00000001"],
    });
    const result = await store.update({ customapiCards: [heating] });
    expect(result.ok && result.changed.toSorted()).toEqual(["customapiCards", "screenMode", "switcherOrder"]);
    expect(store.get()).toMatchObject({
      screenMode: "clock",
      switcherOrder: ["rss", "customapi:00000001"],
    });
  });
});

describe("SettingsStore", () => {
  it("writes a change atomically: flushed temporary file, backup of the old one, then the rename", async () => {
    const { store, files, calls } = setup();
    await store.update({ brightness: 20 });
    // There is nothing to keep before the first write.
    expect(calls.map((call) => call.split(" ")[0])).toEqual(["open", "sync", "close", "rename"]);
    calls.length = 0;
    await store.update({ orientation: "landscape" });
    expect(calls.map((call) => call.split(" ")[0])).toEqual(["open", "sync", "close", "copy", "rename"]);
    expect(calls[0]).toBe(`open ${PATHS.settingsFile}.tmp 600`);
    expect(files.has(`${PATHS.settingsFile}.tmp`)).toBe(false);
    const written = JSON.parse(files.get(PATHS.settingsFile) ?? "{}") as Record<string, unknown>;
    expect(written.orientation).toBe("landscape");
    expect(written.schemaVersion).toBe(SETTINGS_SCHEMA_VERSION);
  });

  it("opens the temporary file for writing (truncating a leftover of a crashed write)", async () => {
    const { store, flags } = setup();
    await store.update({ orientation: "landscape" });
    expect(flags).toEqual(["w"]);
  });

  it("keeps the previous file as the backup on the next write", async () => {
    const { store, files } = setup();
    await store.update({ orientation: "landscape" });
    await store.update({ orientation: "reverse_portrait" });
    expect(JSON.parse(files.get(PATHS.settingsBackupFile) ?? "{}")).toMatchObject({
      orientation: "landscape",
    });
  });

  it("writes a file the loader reads back", async () => {
    const { store, files } = setup();
    await store.update({ brightness: 33, steamId: "76561198000000000" });
    const loaded = await loadSettings({
      files: PATHS,
      fs: { readFile: async (file) => files.get(file) ?? "" },
      log: { info: vi.fn(), warn: vi.fn() },
    });
    expect(loaded).toEqual({ settings: store.get(), complete: true, kept: [], unread: false });
  });

  it("returns the settings and which fields changed", async () => {
    const { store } = setup();
    const result = await store.update({ orientation: "landscape", brightness: DEFAULT_SETTINGS.brightness });
    expect(result).toMatchObject({ ok: true, changed: ["orientation"] });
    expect(store.get().orientation).toBe("landscape");
  });

  it("writes nothing and tells nobody when nothing changed", async () => {
    const { store, calls } = setup();
    expect(await store.update({})).toMatchObject({ ok: true, changed: [] });
    expect(await store.update({ orientation: DEFAULT_SETTINGS.orientation })).toMatchObject({ ok: true });
    expect(calls).toEqual([]);
  });

  it("asks before it writes a change, and changes nothing when the caller refuses", async () => {
    const { store, calls } = setup();
    const allowed = vi.fn(() => false);
    expect(await store.update({ orientation: "landscape" }, allowed)).toEqual({
      ok: false,
      reason: "refused",
    });
    expect(allowed).toHaveBeenCalledWith(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, orientation: "landscape" });
    expect(store.get()).toBe(DEFAULT_SETTINGS);
    expect(calls).toEqual([]);
  });

  it("stamps the start of the colour cycle with the server's clock, whatever the client sent", async () => {
    const { store, files } = setup();
    // A browser whose clock is a day behind, and one that is a day ahead.
    for (const sent of [SERVER_NOW - 86_400_000, SERVER_NOW + 86_400_000]) {
      await store.update({ appColorCycleSince: null });
      expect(await store.update({ appColorCycleSince: sent })).toMatchObject({
        ok: true,
        changed: ["appColorCycleSince"],
      });
      expect(store.get().appColorCycleSince).toBe(SERVER_NOW);
    }
    expect(JSON.parse(files.get(PATHS.settingsFile) ?? "{}")).toMatchObject({
      appColorCycleSince: SERVER_NOW,
    });
  });

  it("turns the colour cycle off with null, and leaves its start alone when another setting changes", async () => {
    const { store } = setup();
    await store.update({ appColorCycleSince: 1 });
    await store.update({ brightness: 30 });
    expect(store.get().appColorCycleSince).toBe(SERVER_NOW);
    expect(await store.update({ appColorCycleSince: null })).toMatchObject({
      ok: true,
      changed: ["appColorCycleSince"],
    });
    expect(store.get().appColorCycleSince).toBeNull();
  });

  it("refuses a start of the colour cycle that is no time", async () => {
    const { store } = setup();
    expect(await store.update({ appColorCycleSince: "now" })).toEqual({
      ok: false,
      reason: "invalid",
      invalid: ["appColorCycleSince"],
    });
    expect(store.get().appColorCycleSince).toBeNull();
  });

  it("caps a brightness above the limit like the exe does", async () => {
    const { store } = setup();
    await store.update({ brightness: 100 });
    expect(store.get().brightness).toBe(BRIGHTNESS_MAX);
  });

  it.each([
    ["an unknown field", { nonsense: 1 }, ["nonsense"]],
    ["a field of the prototype", { toString: "x" }, ["toString"]],
    ["a wrong type", { brightness: "bright" }, ["brightness"]],
    ["a value out of range", { galleryDurationSec: 1 }, ["galleryDurationSec"]],
    ["several wrong fields", { brightness: -1, orientation: "up" }, ["brightness", "orientation"]],
  ])("refuses %s and changes nothing", async (_name, patch, invalid) => {
    const { store, calls } = setup();
    const result = await store.update({ steamId: "1", ...patch });
    expect(result).toEqual({ ok: false, reason: "invalid", invalid });
    expect(store.get()).toEqual(DEFAULT_SETTINGS);
    expect(calls).toEqual([]);
  });

  it("refuses what this variant cannot offer", async () => {
    const { fs } = memoryFs();
    const accepts = vi.fn((_key: string, value: unknown) => value !== "gallery");
    const limits = { accepts, adjust: (settings: AppSettings) => settings };
    const initial = { settings: DEFAULT_SETTINGS, kept: [] };
    const store = new SettingsStore({
      initial,
      files: PATHS,
      fs,
      limits,
      log: { warn: vi.fn() },
      now: Date.now,
    });
    expect(await store.update({ screenMode: "gallery" })).toMatchObject({ invalid: ["screenMode"] });
    expect(await store.update({ screenMode: "rss" })).toMatchObject({ ok: true });
    expect(accepts).toHaveBeenLastCalledWith("screenMode", "rss");
  });

  it("offers everything without limits", async () => {
    const { store } = setup();
    const patch = { screenMode: "mediaplayer", appUseWindowColors: true };
    expect(await store.update(patch)).toMatchObject({ ok: true });
  });

  it("tells when the changes made so far are done", async () => {
    const { store } = setup();
    await store.idle();
    void store.update({ brightness: 20 });
    void store.update({ brightness: 21 });
    await store.idle();
    expect(store.get().brightness).toBe(21);
  });

  it.each([null, "text", 5, [1]])("refuses %j as the whole change", async (patch) => {
    const { store } = setup();
    expect(await store.update(patch)).toEqual({ ok: false, reason: "invalid", invalid: ["(body)"] });
  });

  it.each(["read", "open", "write", "sync", "rename"])(
    "does not take a change over when the %s of the file fails",
    async (failOn) => {
      const { store, log } = setup(failOn);
      expect(await store.update({ orientation: "landscape" })).toEqual({ ok: false, reason: "writeFailed" });
      expect(store.get()).toEqual(DEFAULT_SETTINGS);
      expect(log.warn).toHaveBeenCalledTimes(1);
      expect(String(log.warn.mock.calls[0]?.[0])).not.toBe("");
    },
  );

  it("goes on with the next change after one that blew up on hostile input", async () => {
    const { store } = setup();
    const hostile = {
      get brightness(): number {
        throw new Error("boom");
      },
    };
    await expect(store.update(hostile)).rejects.toThrow("boom");
    expect(await store.update({ brightness: 25 })).toMatchObject({ ok: true });
    expect(store.get().brightness).toBe(25);
  });

  it("runs changes one after the other, also after a failed one", async () => {
    const { store } = setup();
    const results = await Promise.all([
      store.update({ brightness: 20 }),
      store.update({ brightness: "x" }),
      store.update({ orientation: "landscape" }),
    ]);
    expect(results.map((result) => result.ok)).toEqual([true, false, true]);
    expect(store.get()).toMatchObject({ brightness: 20, orientation: "landscape" });
  });
});

describe("a file that is in the way", () => {
  const GOOD = JSON.stringify({ orientation: "landscape" });

  it("never puts a broken file over the good backup, also when the write fails then", async () => {
    const { store, files } = setup("rename");
    files.set(PATHS.settingsFile, "{ broken");
    files.set(PATHS.settingsBackupFile, GOOD);
    expect(await store.update({ brightness: 20 })).toMatchObject({ reason: "writeFailed" });
    expect(files.get(PATHS.settingsBackupFile)).toBe(GOOD);
  });

  it("replaces a broken file, and keeps its successor as the backup later", async () => {
    const { store, files } = setup();
    files.set(PATHS.settingsFile, "{ broken");
    files.set(PATHS.settingsBackupFile, GOOD);
    await store.update({ brightness: 20 });
    expect(files.get(PATHS.settingsBackupFile)).toBe(GOOD);
    // Somebody may have edited it by hand.
    expect(files.get(`${PATHS.settingsFile}.broken`)).toBe("{ broken");
    await store.update({ brightness: 21 });
    expect(JSON.parse(files.get(PATHS.settingsBackupFile) ?? "")).toMatchObject({ brightness: 20 });
  });

  it("is not replaced while it cannot be read", async () => {
    const { store, files, calls } = setup("read");
    files.set(PATHS.settingsFile, GOOD);
    expect(await store.update({ brightness: 20 })).toMatchObject({ reason: "writeFailed" });
    expect(calls).toEqual([]);
    expect([...files.keys()]).toEqual([PATHS.settingsFile]);
  });

  it("keeps its settings when it could be read only after the start", async () => {
    const { store, files, fs, log } = setup(undefined, true);
    const newer = { ...card("0000000a", ""), setup: { title: "Garden", newer: 1 } };
    const content = { orientation: "landscape", clockMinimal: true, customapiCards: [newer] };
    files.set(PATHS.settingsFile, JSON.stringify(content));
    const locked = Object.assign(new Error("EIO"), { code: "EIO" });
    const read = vi.spyOn(fs, "readFile").mockRejectedValue(locked);
    expect(await store.update({ brightness: 20 })).toMatchObject({ reason: "writeFailed" });
    expect(await store.dropKept("0000000a")).toBe(false);
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("EIO"));
    expect([...files.keys()]).toEqual([PATHS.settingsFile]);

    read.mockRestore();
    expect(await store.update({ brightness: 20 })).toMatchObject({ ok: true, changed: ["brightness"] });
    const saved = { orientation: "landscape", clockMinimal: true, brightness: 20 };
    expect(store.get()).toMatchObject(saved);
    expect(store.kept().map(({ id }) => id)).toEqual(["0000000a"]);
    expect(JSON.parse(files.get(PATHS.settingsFile) ?? "")).toMatchObject(saved);
    // Read once: from now on the store knows what is in it.
    files.set(PATHS.settingsFile, GOOD);
    await store.update({ brightness: 21 });
    expect(store.get()).toMatchObject({ clockMinimal: true, brightness: 21 });
  });

  it("is replaced when it turns out to be damaged after the start", async () => {
    const { store, files } = setup(undefined, true);
    files.set(PATHS.settingsFile, "{ broken");
    expect(await store.update({ brightness: 20 })).toMatchObject({ ok: true });
    expect(store.get()).toEqual({ ...DEFAULT_SETTINGS, brightness: 20 });
  });

  it("is waited for while another program holds it", async () => {
    const { store, fs, log } = setup();
    const locked = Object.assign(new Error("EPERM"), { code: "EPERM" });
    await store.update({ brightness: 20 });
    for (const name of ["readFile", "open", "copyFile", "rename"] as const) {
      vi.spyOn(fs, name).mockRejectedValueOnce(locked);
    }
    expect(await store.update({ brightness: 21 })).toMatchObject({ ok: true });
    expect(log.warn).not.toHaveBeenCalled();
  });
});

describe("what the log says about the files", () => {
  it("names the cause of a failed write", async () => {
    const { store, log } = setup("open");
    await store.update({ brightness: 20 });
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("EACCES"));
  });

  it("says nothing about the missing backup of the first write, and once that backups fail", async () => {
    const fine = setup();
    await fine.store.update({ brightness: 20 });
    await fine.store.update({ brightness: 21 });
    expect(fine.log.warn).not.toHaveBeenCalled();
    const failing = setup("copy");
    expect((await failing.store.update({ brightness: 20 })).ok).toBe(true);
    expect((await failing.store.update({ brightness: 21 })).ok).toBe(true);
    expect((await failing.store.update({ brightness: 22 })).ok).toBe(true);
    expect(failing.log.warn).toHaveBeenCalledTimes(1);
    expect(failing.log.warn).toHaveBeenCalledWith(expect.stringContaining("ENOSPC"));
  });

  it("says again that backups fail after one that worked", async () => {
    const { store, log, fs } = setup();
    await store.update({ brightness: 19 });
    const full = Object.assign(new Error("ENOSPC"), { code: "ENOSPC" });
    const copy = vi.spyOn(fs, "copyFile").mockRejectedValueOnce(full);
    await store.update({ brightness: 20 });
    await store.update({ brightness: 21 });
    expect(log.warn).toHaveBeenCalledTimes(1);
    copy.mockRejectedValueOnce(full);
    await store.update({ brightness: 22 });
    expect(log.warn).toHaveBeenCalledTimes(2);
  });
});

describe("the state of the store between changes", () => {
  it("does not read a file it has not been told about", async () => {
    const memory = memoryFs();
    memory.files.set(PATHS.settingsFile, JSON.stringify({ clockMinimal: true }));
    const initial = { settings: DEFAULT_SETTINGS, kept: [] };
    const log = { warn: vi.fn() };
    const store = new SettingsStore({ initial, files: PATHS, fs: memory.fs, log, now: Date.now });
    await store.update({ brightness: 20 });
    expect(store.get()).toEqual({ ...DEFAULT_SETTINGS, brightness: 20 });
  });

  it("tells that the backup of the very first change could not be written", async () => {
    const { store, files, log } = setup("copy");
    files.set(PATHS.settingsFile, "{}");
    await store.update({ brightness: 20 });
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("ENOSPC"));
  });

  it("drops only the card it is told to", async () => {
    const kept = ["0000000a", "0000000b"].map((id) => ({ id, name: "", value: {}, place: 0, turn: null }));
    const { fs } = memoryFs();
    const initial = { settings: DEFAULT_SETTINGS, kept };
    const log = { warn: vi.fn() };
    const store = new SettingsStore({ initial, files: PATHS, fs, log, now: Date.now });
    expect(await store.dropKept("0000000a")).toBe(true);
    expect(store.kept().map(({ id }) => id)).toEqual(["0000000b"]);
  });

  it("does not try to write while the file still cannot be read", async () => {
    const { store, log } = setup("read", true);
    expect(await store.update({ brightness: 20 })).toEqual({ ok: false, reason: "writeFailed" });
    expect(log.warn).toHaveBeenCalledTimes(1);
  });
});
