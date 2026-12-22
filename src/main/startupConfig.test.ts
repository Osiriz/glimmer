import { describe, expect, it } from "vitest";
import { DEFAULT_STARTUP_CONFIG } from "../shared/app/startupConfig";
import { readStartupConfig, writeStartupConfig } from "./startupConfig";
import type { StartupFs } from "./startupConfig";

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
      if (content === undefined) throw new Error("ENOENT");
      return content;
    },
    writeFileSync: (path, data) => {
      if (failWrite) throw new Error("EACCES");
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
    const config = { softwareRendering: true, language: "de", updateCheck: false } as const;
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
