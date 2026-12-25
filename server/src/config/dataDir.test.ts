import * as path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { DATA_DIR_MODE, dataLayout, prepareDataDir } from "./dataDir";
import type { DataDirFs } from "./dataDir";

/**
 * A fake file system that records calls.
 * @param failures which calls reject
 * @returns the fake and its call log
 */
function fakeFs(failures: Partial<Record<keyof DataDirFs, Error>> = {}) {
  const calls: string[] = [];
  const call = (name: keyof DataDirFs, detail: string): Promise<void> => {
    calls.push(`${name} ${detail}`);
    const failure = failures[name];
    return failure ? Promise.reject(failure) : Promise.resolve();
  };
  const fs: DataDirFs = {
    mkdir: vi.fn((dir: string, options: { recursive: true; mode: number }) =>
      call("mkdir", `${dir} ${options.mode.toString(8)}`),
    ),
    chmod: vi.fn((target: string, mode: number) => call("chmod", `${target} ${mode.toString(8)}`)),
    access: vi.fn((target: string, mode: number) => call("access", `${target} ${mode}`)),
  };
  return { fs, calls };
}

const ROOT = path.resolve("data");

describe("dataLayout", () => {
  it("puts every file inside the data folder", () => {
    const layout = dataLayout(ROOT);
    expect(layout.root).toBe(ROOT);
    for (const file of [
      layout.settingsFile,
      layout.settingsBackupFile,
      layout.startupFile,
      layout.secretKeyFile,
      layout.pinFile,
      layout.browserProfileDir,
    ]) {
      expect(path.dirname(file)).toBe(ROOT);
    }
    expect(path.basename(layout.settingsFile)).toBe("settings.json");
    expect(path.basename(layout.settingsBackupFile)).toBe("settings.json.bak");
    expect(path.basename(layout.startupFile)).toBe("startup.json");
    expect(path.basename(layout.secretKeyFile)).toBe("secret.key");
    expect(path.basename(layout.pinFile)).toBe("page-pin.bin");
  });
});

describe("prepareDataDir", () => {
  it("creates the folder privately, checks it can be written and makes it private", async () => {
    const { fs, calls } = fakeFs();
    const prepared = await prepareDataDir(ROOT, fs);
    expect(calls).toEqual([`mkdir ${ROOT} 700`, `access ${ROOT} 2`, `chmod ${ROOT} 700`]);
    expect(prepared).toEqual({ layout: dataLayout(ROOT), private: true });
    expect(DATA_DIR_MODE).toBe(0o700);
  });

  it("goes on but reports it when the mode cannot be set", async () => {
    const { fs } = fakeFs({ chmod: Object.assign(new Error("EPERM"), { code: "EPERM" }) });
    expect((await prepareDataDir(ROOT, fs)).private).toBe(false);
  });

  it.each(["mkdir", "access"] as const)(
    "refuses to start when %s fails, without the path in the message",
    async (name) => {
      const cause = Object.assign(new Error("EACCES"), { code: "EACCES" });
      const { fs } = fakeFs({ [name]: cause });
      const error = await prepareDataDir(ROOT, fs).then(
        () => null,
        (e: unknown) => e as Error,
      );
      expect(error).toBeInstanceOf(Error);
      expect(error?.message).not.toContain(ROOT);
      expect(error?.message).toContain("EACCES");
      expect(error?.message).toContain("10001");
      expect(error?.cause).toBe(cause);
    },
  );
});
