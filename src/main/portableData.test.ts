import * as path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  PORTABLE_DATA_DIR_NAME,
  portableExecutable,
  resolvePortableDataDir,
  usePortableData,
} from "./portableData";
import type { PortableAppPaths, PortableFs } from "./portableData";

const EXE_DIR = path.resolve("portable", "stick");
const EXE_FILE = path.join(EXE_DIR, "Glimmer 1.0.0.exe");
const DATA_DIR = path.join(EXE_DIR, PORTABLE_DATA_DIR_NAME);

describe("the folder name", () => {
  // Documented in docs/user-guide.md: users copy their data into this folder.
  it("is GlimmerData", () => {
    expect(PORTABLE_DATA_DIR_NAME).toBe("GlimmerData");
  });
});

/**
 * A file system that can be told to fail.
 * @param failing the calls that throw
 * @returns the fake and its spies
 */
function fakeFs(failing: ReadonlyArray<keyof PortableFs> = []): PortableFs & {
  mkdirSync: ReturnType<typeof vi.fn>;
  writeFileSync: ReturnType<typeof vi.fn>;
  rmSync: ReturnType<typeof vi.fn>;
} {
  const call = (name: keyof PortableFs) =>
    vi.fn(() => {
      if (failing.includes(name)) throw new Error("denied");
    });
  return { mkdirSync: call("mkdirSync"), writeFileSync: call("writeFileSync"), rmSync: call("rmSync") };
}

describe("portableExecutable", () => {
  it("returns the executable the launcher reports", () => {
    expect(portableExecutable({ PORTABLE_EXECUTABLE_FILE: EXE_FILE })).toBe(EXE_FILE);
  });

  it.each([
    ["missing", {}],
    ["empty", { PORTABLE_EXECUTABLE_FILE: "" }],
    ["relative", { PORTABLE_EXECUTABLE_FILE: "Glimmer.exe" }],
  ])("is null when the variable is %s", (_name, env) => {
    expect(portableExecutable(env)).toBeNull();
  });
});

describe("resolvePortableDataDir", () => {
  it("creates the data folder next to the executable and returns it", () => {
    const fsApi = fakeFs();
    expect(resolvePortableDataDir({ PORTABLE_EXECUTABLE_DIR: EXE_DIR }, fsApi)).toBe(DATA_DIR);
    expect(fsApi.mkdirSync).toHaveBeenCalledWith(DATA_DIR, { recursive: true });
  });

  it("removes the file it wrote to test the folder", () => {
    const fsApi = fakeFs();
    resolvePortableDataDir({ PORTABLE_EXECUTABLE_DIR: EXE_DIR }, fsApi);
    expect(fsApi.writeFileSync).toHaveBeenCalledTimes(1);
    const probe = fsApi.writeFileSync.mock.calls[0]![0];
    expect(path.dirname(probe)).toBe(DATA_DIR);
    expect(fsApi.rmSync).toHaveBeenCalledWith(probe, { force: true });
  });

  it("still uses the folder when the test file cannot be removed", () => {
    expect(resolvePortableDataDir({ PORTABLE_EXECUTABLE_DIR: EXE_DIR }, fakeFs(["rmSync"]))).toBe(DATA_DIR);
  });

  it.each([
    ["missing", {}],
    ["empty", { PORTABLE_EXECUTABLE_DIR: "" }],
    ["relative", { PORTABLE_EXECUTABLE_DIR: "stick" }],
  ])("is null and touches no file when the variable is %s", (_name, env) => {
    const fsApi = fakeFs();
    expect(resolvePortableDataDir(env, fsApi)).toBeNull();
    expect(fsApi.mkdirSync).not.toHaveBeenCalled();
    expect(fsApi.writeFileSync).not.toHaveBeenCalled();
  });

  it("uses the real file system unless one is handed in", () => {
    expect(resolvePortableDataDir({})).toBeNull();
  });

  it("is null when the folder cannot be created", () => {
    expect(resolvePortableDataDir({ PORTABLE_EXECUTABLE_DIR: EXE_DIR }, fakeFs(["mkdirSync"]))).toBeNull();
  });

  it("is null when the folder cannot be written to", () => {
    const fsApi = fakeFs(["writeFileSync"]);
    expect(resolvePortableDataDir({ PORTABLE_EXECUTABLE_DIR: EXE_DIR }, fsApi)).toBeNull();
    expect(fsApi.rmSync).not.toHaveBeenCalled();
  });
});

/**
 * The app's path setters as spies.
 * @returns the fake
 */
function fakeApp() {
  return {
    setPath: vi.fn<PortableAppPaths["setPath"]>(),
    setAppLogsPath: vi.fn<PortableAppPaths["setAppLogsPath"]>(),
  };
}

describe("usePortableData", () => {
  it("moves the data, the session data and the logs into the data folder", () => {
    const app = fakeApp();
    expect(usePortableData(app, { PORTABLE_EXECUTABLE_DIR: EXE_DIR }, fakeFs())).toBe(DATA_DIR);
    expect(app.setPath).toHaveBeenCalledWith("userData", DATA_DIR);
    expect(app.setPath).toHaveBeenCalledWith("sessionData", DATA_DIR);
    expect(app.setAppLogsPath).toHaveBeenCalledWith(path.join(DATA_DIR, "logs"));
  });

  it("changes nothing outside a portable run", () => {
    const app = fakeApp();
    expect(usePortableData(app, {}, fakeFs())).toBeNull();
    expect(app.setPath).not.toHaveBeenCalled();
    expect(app.setAppLogsPath).not.toHaveBeenCalled();
  });

  it("keeps the usual folders when the data folder cannot be written to", () => {
    const app = fakeApp();
    expect(usePortableData(app, { PORTABLE_EXECUTABLE_DIR: EXE_DIR }, fakeFs(["writeFileSync"]))).toBeNull();
    expect(app.setPath).not.toHaveBeenCalled();
  });

  it("reads the process environment by default", () => {
    const app = fakeApp();
    const previous = process.env["PORTABLE_EXECUTABLE_DIR"];
    delete process.env["PORTABLE_EXECUTABLE_DIR"];
    try {
      expect(usePortableData(app)).toBeNull();
    } finally {
      if (previous !== undefined) process.env["PORTABLE_EXECUTABLE_DIR"] = previous;
    }
  });
});
