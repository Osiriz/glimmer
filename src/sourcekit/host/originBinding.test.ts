import { describe, expect, it, vi } from "vitest";
import type { KeyFileSystem } from "../../core/keyStore";
import { OriginBinding } from "./originBinding";

const FILE = "/data/pihole-origin.txt";
const HOME = "http://192.168.1.53";
const OTHER = "http://192.168.1.54";

/**
 * A binding over files in memory.
 * @returns the binding, the files and the file system
 */
function setup() {
  const files = new Map<string, Buffer>();
  const fs = {
    readFile: vi.fn(async (file: string) => {
      const data = files.get(file);
      if (!data) throw Object.assign(new Error("missing"), { code: "ENOENT" });
      return data;
    }),
    writeFile: vi.fn(async (file: string, data: Buffer) => void files.set(file, data)),
    rename: vi.fn(async () => undefined),
    rm: vi.fn(async (file: string, _options: { force: boolean }) => void files.delete(file)),
  } satisfies KeyFileSystem;
  return { binding: new OriginBinding(FILE, fs), files, fs };
}

describe("OriginBinding", () => {
  it("binds the secret to the first address and refuses another one, without forgetting the first", async () => {
    const { binding, files } = setup();
    expect(await binding.allows(HOME)).toBe(true);
    expect(files.get(FILE)?.toString("utf8")).toBe(HOME);
    expect(await binding.allows(OTHER)).toBe(false);
    expect(await binding.allows(HOME)).toBe(true);
  });

  it("takes another port or scheme for another address", async () => {
    const { binding } = setup();
    await binding.allows(HOME);
    expect(await binding.allows(`${HOME}:8080`)).toBe(false);
    expect(await binding.allows(HOME.replace("http", "https"))).toBe(false);
  });

  it("binds again after a reset, also when nothing was bound", async () => {
    const { binding, fs } = setup();
    await binding.reset();
    expect(fs.rm).toHaveBeenCalledWith(FILE, { force: true });
    await binding.allows(HOME);
    await binding.reset();
    expect(await binding.allows(OTHER)).toBe(true);
  });

  it("gives no permission when the file cannot be read, and overwrites nothing", async () => {
    const { binding, fs } = setup();
    fs.readFile.mockRejectedValueOnce(Object.assign(new Error(`locked ${FILE}`), { code: "EBUSY" }));
    const failure = binding.allows(HOME);
    await expect(failure).rejects.toThrow("EBUSY");
    await expect(failure).rejects.not.toThrow(FILE);
    expect(fs.writeFile).not.toHaveBeenCalled();
  });

  it("gives no permission when the address cannot be remembered, and names the code without the path", async () => {
    const { binding, fs } = setup();
    fs.writeFile.mockRejectedValueOnce(Object.assign(new Error(`full ${FILE}`), { code: "ENOSPC" }));
    const failure = binding.allows(HOME);
    await expect(failure).rejects.toThrow("ENOSPC");
    await expect(failure).rejects.not.toThrow(FILE);
  });
});

describe("OriginBinding and a file that cannot be read", () => {
  it("keeps the file error as the cause", async () => {
    const { binding, fs } = setup();
    const error = Object.assign(new Error("busy"), { code: "EBUSY" });
    fs.readFile.mockRejectedValue(error);
    await expect(binding.allows(HOME)).rejects.toMatchObject({ cause: error });
  });
});
