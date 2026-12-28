import { describe, expect, it, vi } from "vitest";
import { DEFAULT_STARTUP_CONFIG } from "../shared/app/startupConfig";
import { readStartupConfig, updateStartupConfig, writeStartupConfig } from "./startupConfig";
import type { StartupFs } from "./startupConfig";
import { thrownMessage } from "../testUtils";

/**
 * An in-memory file system.
 * @param files the initial files
 * @param failWrite whether writing throws
 * @returns the file system and its files
 */
function memoryFs(
  files: Record<string, string> = {},
  failWrite = false,
): StartupFs & { files: Map<string, string> } {
  const map = new Map(Object.entries(files));
  return {
    files: map,
    readFileSync: (path) => {
      const content = map.get(path);
      if (content === undefined) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      return content;
    },
    writeFileSync: (path, data) => {
      if (failWrite) throw Object.assign(new Error("EACCES C:\\Users\\someone\\a.json"), { code: "EACCES" });
      map.set(path, data);
    },
    renameSync: (from, to) => {
      map.set(to, map.get(from) ?? "");
      map.delete(from);
    },
  };
}

describe("readStartupConfig", () => {
  it("reads the stored choice", () => {
    expect(readStartupConfig("a.json", memoryFs({ "a.json": '{"softwareRendering": true}' }))).toEqual({
      ...DEFAULT_STARTUP_CONFIG,
      softwareRendering: true,
    });
  });

  it("starts with hardware rendering when the file is missing", () => {
    expect(readStartupConfig("a.json", memoryFs())).toEqual(DEFAULT_STARTUP_CONFIG);
  });

  it("starts with hardware rendering when the file is broken", () => {
    expect(readStartupConfig("a.json", memoryFs({ "a.json": "{" }))).toEqual(DEFAULT_STARTUP_CONFIG);
  });

  it("uses the real file system by default (a missing file gives the default)", () => {
    expect(readStartupConfig("/this/path/does/not/exist/startup.json")).toEqual(DEFAULT_STARTUP_CONFIG);
  });
});

describe("writeStartupConfig", () => {
  it("stores the choice and leaves no temporary file", () => {
    const fs = memoryFs();
    const config = {
      softwareRendering: true,
      language: "de",
      updateCheck: false,
      settingsMoved: true,
      settingsInFile: true,
    } as const;
    writeStartupConfig("a.json", config, fs);
    expect(readStartupConfig("a.json", fs)).toEqual(config);
    expect([...fs.files.keys()]).toEqual(["a.json"]);
  });

  it("passes a write error on and keeps the old file", () => {
    const fs = memoryFs({ "a.json": '{"softwareRendering": true}' }, true);
    expect(() => writeStartupConfig("a.json", { ...DEFAULT_STARTUP_CONFIG }, fs)).toThrow();
    expect(readStartupConfig("a.json", fs).softwareRendering).toBe(true);
  });
});

describe("startup config file access", () => {
  it("reads and writes as utf8, writing next to the final name first", () => {
    const calls: string[] = [];
    const fs: StartupFs = {
      readFileSync: (path, encoding) => {
        calls.push(`read ${path} ${encoding}`);
        return '{"softwareRendering": true}';
      },
      writeFileSync: (path, _data, encoding) => {
        calls.push(`write ${path} ${encoding}`);
      },
      renameSync: (from, to) => {
        calls.push(`rename ${from} ${to}`);
      },
    };
    readStartupConfig("a.json", fs);
    writeStartupConfig("a.json", { ...DEFAULT_STARTUP_CONFIG }, fs);
    expect(calls).toEqual(["read a.json utf8", "write a.json.tmp utf8", "rename a.json.tmp a.json"]);
  });
});

/**
 * A file system whose file is locked.
 * @returns the file system with a write that is recorded
 */
function lockedFs() {
  return {
    readFileSync: () => {
      throw Object.assign(new Error("EBUSY C:\\Users\\someone\\a.json"), { code: "EBUSY" });
    },
    writeFileSync: vi.fn(),
    renameSync: vi.fn(),
  };
}

describe("an unreadable start-up config", () => {
  it("is told with its code, a missing or broken file is not", () => {
    const told = vi.fn();
    expect(readStartupConfig("a.json", lockedFs(), told)).toEqual(DEFAULT_STARTUP_CONFIG);
    expect(told.mock.calls).toEqual([["EBUSY"]]);
    readStartupConfig("a.json", memoryFs(), told);
    readStartupConfig("a.json", memoryFs({ "a.json": "{" }), told);
    expect(told).toHaveBeenCalledTimes(1);
  });

  it("gives the defaults when nobody wants to be told", () => {
    expect(readStartupConfig("a.json", lockedFs())).toEqual(DEFAULT_STARTUP_CONFIG);
  });
});

describe("updateStartupConfig", () => {
  it("changes one choice and keeps the others", () => {
    const fs = memoryFs({ "a.json": '{"softwareRendering": true, "language": "de", "updateCheck": false}' });
    updateStartupConfig("a.json", { language: "fr" }, fs);
    expect(readStartupConfig("a.json", fs)).toEqual({
      softwareRendering: true,
      language: "fr",
      updateCheck: false,
      settingsMoved: false,
      settingsInFile: false,
    });
  });

  it.each([
    ["a missing file", {}],
    ["a broken file", { "a.json": "{" }],
  ] as const)("starts from the defaults with %s", (_name, files) => {
    const fs = memoryFs(files);
    updateStartupConfig("a.json", { softwareRendering: true }, fs);
    expect(readStartupConfig("a.json", fs)).toEqual({ ...DEFAULT_STARTUP_CONFIG, softwareRendering: true });
  });

  it("does not replace a file that cannot be read right now: the other choices would be lost", () => {
    const fs = lockedFs();
    const message = thrownMessage(() => updateStartupConfig("a.json", { language: "fr" }, fs));
    expect(message).toContain("EBUSY");
    expect(message).not.toContain("someone");
    expect(fs.writeFileSync).not.toHaveBeenCalled();
  });

  it("names the code of a failed write, not the path", () => {
    const message = thrownMessage(() =>
      updateStartupConfig("a.json", { language: "fr" }, memoryFs({}, true)),
    );
    expect(message).toContain("EACCES");
    expect(message).not.toContain("someone");
  });

  it("uses the real file system by default", () => {
    expect(() => updateStartupConfig("/this/path/does/not/exist/startup.json", {})).toThrow("ENOENT");
  });
});
