import { afterEach, describe, expect, it, vi } from "vitest";
import { LanguageService, registerLanguageIpc } from "./language";
import type { StartupFs } from "../core/startupConfig";
import { getLanguage, setLanguage } from "../shared/i18n/translate";

afterEach(() => setLanguage("en"));

/**
 * An in-memory file system.
 * @param content the content of the config file (none: the file does not exist)
 * @param failWrite whether writing throws
 * @returns the file system and its files
 */
function memoryFs(content?: string, failWrite = false): StartupFs & { files: Map<string, string> } {
  const files = new Map<string, string>(content === undefined ? [] : [["startup.json", content]]);
  return {
    files,
    readFileSync: (path) => {
      const text = files.get(path);
      if (text === undefined) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      return text;
    },
    writeFileSync: (path, data) => {
      if (failWrite) throw new Error("EACCES C:\\Users\\someone\\startup.json.tmp");
      files.set(path, data);
    },
    renameSync: (from, to) => {
      files.set(to, files.get(from) ?? "");
      files.delete(from);
    },
  };
}

/**
 * A service over a fake file and a fake system language list.
 * @param content the content of the config file
 * @param system the preferred languages of the operating system
 * @param failWrite whether writing throws
 * @returns the service and the file system
 */
function service(content: string | undefined, system: string[], failWrite = false) {
  const fs = memoryFs(content, failWrite);
  return { fs, service: new LanguageService({ file: "startup.json", systemLanguages: () => system, fs }) };
}

describe("LanguageService", () => {
  it("follows the operating system when nothing is saved", () => {
    const { service: german } = service(undefined, ["de-DE", "en-US"]);
    expect(german.state).toEqual({ preference: "system", language: "de", systemLanguage: "de" });
    expect(getLanguage()).toBe("de");
    const { service: other } = service(undefined, ["it-IT"]);
    expect(other.language).toBe("en");
    expect(getLanguage()).toBe("en");
  });

  it("uses a saved choice over the operating system", () => {
    const { service: chosen } = service('{"softwareRendering": false, "language": "en"}', ["de-DE"]);
    expect(chosen.state).toEqual({ preference: "en", language: "en", systemLanguage: "de" });
  });

  it("saves a choice, keeps the other setting of the file and tells whether the language changed", () => {
    const { service: s, fs } = service('{"softwareRendering": true, "language": "system"}', ["en-US"]);
    expect(s.set("de")).toBe(true);
    expect(s.language).toBe("de");
    expect(getLanguage()).toBe("de");
    expect(JSON.parse(fs.files.get("startup.json") ?? "")).toEqual({
      softwareRendering: true,
      language: "de",
      updateCheck: true,
      settingsMoved: false,
      settingsInFile: false,
    });
    // Another choice that gives the same language is no change for the texts.
    expect(s.set("de")).toBe(false);
  });

  it("does not leak the path of a failed write and keeps the old choice", () => {
    const { service: s } = service(undefined, ["en-US"], true);
    expect(() => s.set("de")).toThrow(/^(?!.*Users).*$/);
    expect(s.state.preference).toBe("system");
    expect(getLanguage()).toBe("en");
  });
});

type Listener = (event: never, ...args: unknown[]) => unknown;

/**
 * Register the channels with fakes.
 * @param authorized whether the sender is the main window
 * @returns the way to call the channels and the fakes
 */
function ipc(authorized = true) {
  const handlers = new Map<string, Listener>();
  const listeners = new Map<string, Listener>();
  const onChanged = vi.fn();
  const { service: s, fs } = service(undefined, ["en-US"]);
  registerLanguageIpc({
    ipc: {
      handle: (channel, listener) => handlers.set(channel, listener as Listener),
      on: (channel, listener) => listeners.set(channel, listener as Listener),
    },
    isMainRenderer: () => authorized,
    service: s,
    onChanged,
  });
  const ask = (...args: unknown[]) => {
    const event = { returnValue: undefined as unknown };
    listeners.get("app:getLanguage")!(event as never, ...args);
    return event.returnValue;
  };
  const set = (...args: unknown[]) => handlers.get("app:setLanguage")!({} as never, ...args);
  return { ask, set, onChanged, fs };
}

describe("registerLanguageIpc", () => {
  it("answers the synchronous question with the state", () => {
    expect(ipc().ask()).toEqual({ preference: "system", language: "en", systemLanguage: "en" });
  });

  it("answers a stranger with null so that its call never hangs", () => {
    expect(ipc(false).ask()).toBeNull();
  });

  it("does not look at the arguments of a stranger", () => {
    expect(ipc(false).ask(1)).toBeNull();
  });

  it("refuses arguments on the question", () => {
    expect(() => ipc().ask(1)).toThrow();
  });

  it("saves a choice and tells about a change only when the language changed", () => {
    const { set, onChanged, fs } = ipc();
    set("en");
    expect(onChanged).not.toHaveBeenCalled();
    set("de");
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fs.files.get("startup.json") ?? "").language).toBe("de");
  });

  it("refuses an invalid choice and a stranger", () => {
    const { set, onChanged } = ipc();
    expect(() => set("it")).toThrow();
    expect(() => set()).toThrow();
    expect(() => ipc(false).set("de")).toThrow();
    expect(onChanged).not.toHaveBeenCalled();
  });
});
