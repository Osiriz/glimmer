import { randomBytes } from "node:crypto";
import * as nodeFs from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createFileSafeStorage, SECRET_FILE_MODE } from "./fileSafeStorage";
import type { KeyFileFs } from "./fileSafeStorage";
import { SAFE_STORAGE_CONTRACT } from "../../../src/testContracts/safeStorageContract";

const KEY_HEX = "ab".repeat(32);

/**
 * An error with a code, like the file system's.
 * @param code the code
 * @returns the error
 */
function failure(code: string): Error {
  return Object.assign(new Error(code), { code });
}

/**
 * A file system with the key file in memory.
 * @param content the key file's content (undefined: no file)
 * @returns the file system and what it recorded
 */
function fakeFs(content?: string) {
  const state = { content, writes: [] as { data: string; mode: number; flag: string }[] };
  const fs: KeyFileFs = {
    readFile: async () => {
      if (state.content === undefined) throw failure("ENOENT");
      return state.content;
    },
    writeFile: async (_file, data, options) => {
      state.writes.push({ data, ...options });
      state.content = data;
    },
  };
  return { fs, state };
}

/**
 * A storage over a fake file system.
 * @param content the key file's content (undefined: no file)
 * @param overrides file system calls that differ
 * @returns the storage, the file system's state and the log
 */
function setup(content?: string, overrides: Partial<KeyFileFs> = {}) {
  const { fs, state } = fakeFs(content);
  const log = { warn: vi.fn() };
  const storage = createFileSafeStorage({
    keyFile: "/data/secret.key",
    fs: { ...fs, ...overrides },
    randomBytes,
    log,
  });
  return { storage, state, log };
}

describe("createFileSafeStorage", () => {
  it.each([
    [true, 1],
    [false, 0],
  ])("reports a new key file only when secrets are stored already (%s)", async (stored, warnings) => {
    const log = { warn: vi.fn() };
    const storage = createFileSafeStorage({
      keyFile: "/data/secret.key",
      fs: fakeFs().fs,
      randomBytes,
      hasSecrets: async () => stored,
      log,
    });
    await storage.isAsyncEncryptionAvailable();
    await storage.isAsyncEncryptionAvailable();
    expect(log.warn).toHaveBeenCalledTimes(warnings);
  });

  it("creates a missing key file, private, and never overwrites a file", async () => {
    const { storage, state, log } = setup();
    expect(await storage.isAsyncEncryptionAvailable()).toBe(true);
    expect(state.writes).toHaveLength(1);
    expect(state.writes[0]).toMatchObject({ mode: SECRET_FILE_MODE, flag: "wx" });
    expect(state.content).toMatch(/^[0-9a-f]{64}\n$/);
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("round-trips a secret with a fresh IV for every write", async () => {
    const { storage } = setup(KEY_HEX);
    const first = await storage.encryptStringAsync("a secret");
    const second = await storage.encryptStringAsync("a secret");
    expect(first.equals(second)).toBe(false);
    expect(first.includes(Buffer.from("a secret"))).toBe(false);
    expect((await storage.decryptStringAsync(first)).result).toBe("a secret");
    expect((await storage.decryptStringAsync(second)).result).toBe("a secret");
  });

  it("reads the key only once", async () => {
    const readFile = vi.fn(async () => KEY_HEX);
    const { storage } = setup(undefined, { readFile });
    await storage.encryptStringAsync("x");
    await storage.encryptStringAsync("y");
    expect(readFile).toHaveBeenCalledTimes(1);
  });

  it("does not decrypt with another key, a changed file or an unknown format", async () => {
    const { storage } = setup(KEY_HEX);
    const other = setup("cd".repeat(32)).storage;
    const encrypted = await storage.encryptStringAsync("a secret");
    await expect(other.decryptStringAsync(encrypted)).rejects.toThrow();
    const changed = Buffer.from(encrypted);
    changed[changed.length - 1] = (changed[changed.length - 1] ?? 0) ^ 1;
    await expect(storage.decryptStringAsync(changed)).rejects.toThrow();
    const unknown = Buffer.from(encrypted);
    unknown[0] = 9;
    await expect(storage.decryptStringAsync(unknown)).rejects.toThrow();
    await expect(storage.decryptStringAsync(Buffer.from("x"))).rejects.toThrow();
  });

  it("is unavailable, and says so once, when the key file is not a key", async () => {
    const { storage, log } = setup("not a key");
    expect(await storage.isAsyncEncryptionAvailable()).toBe(false);
    expect(await storage.isAsyncEncryptionAvailable()).toBe(false);
    await expect(storage.encryptStringAsync("x")).rejects.toThrow();
    await expect(storage.decryptStringAsync(Buffer.alloc(40))).rejects.toThrow();
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it("refuses with its own error, not a failure from the crypto library, and with a message", async () => {
    const encrypted = await setup(KEY_HEX).storage.encryptStringAsync("a secret");
    const noKey = setup("not a key").storage;
    // The key is missing: the library must not even be asked.
    const missing = [
      await noKey.encryptStringAsync("x").catch((error: unknown) => error),
      await noKey.decryptStringAsync(encrypted).catch((error: unknown) => error),
    ];
    // The stored value is too short for its header, with the right version byte.
    const header = Buffer.concat([Buffer.from([1]), Buffer.alloc(12), Buffer.alloc(5)]);
    const short = await setup(KEY_HEX)
      .storage.decryptStringAsync(header)
      .catch((error: unknown) => error);
    for (const error of [...missing, short]) {
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).constructor).toBe(Error);
      expect((error as Error).message).not.toBe("");
    }
  });

  it("says why it cannot store, differently for each cause", async () => {
    const warnings: string[] = [];
    const causes = [
      setup(undefined, {
        readFile: async () => {
          throw failure("EACCES");
        },
      }),
      setup(undefined, {
        writeFile: async () => {
          throw failure("EROFS");
        },
      }),
      setup("not a key"),
    ];
    for (const { storage, log } of causes) {
      await storage.isAsyncEncryptionAvailable();
      warnings.push(String(log.warn.mock.calls[0]?.[0]));
    }
    expect(new Set(warnings).size).toBe(3);
    // Every message says more than what the three have in common.
    let common = 0;
    while (warnings.every((text) => text[common] === (warnings[0] as string)[common])) common++;
    for (const text of warnings) expect(text.length).toBeGreaterThan(common);
    expect(common).toBeGreaterThan(0);
  });

  it("round-trips an empty secret (the encrypted value is only the header)", async () => {
    const { storage } = setup(KEY_HEX);
    const encrypted = await storage.encryptStringAsync("");
    expect((await storage.decryptStringAsync(encrypted)).result).toBe("");
  });

  it("reads the key file as text and accepts the newline it writes itself", async () => {
    const readFile = vi.fn(async () => `${KEY_HEX}\n`);
    const { storage } = setup(undefined, { readFile });
    expect(await storage.isAsyncEncryptionAvailable()).toBe(true);
    expect(readFile).toHaveBeenCalledWith("/data/secret.key", "utf8");
  });

  it.each([`${KEY_HEX}0`, `zz${KEY_HEX}`, `${KEY_HEX}zz`, KEY_HEX.slice(1)])(
    "is unavailable when the key file holds more or less than the 64 hexadecimal characters (%s)",
    async (content) => {
      const { storage } = setup(content);
      expect(await storage.isAsyncEncryptionAvailable()).toBe(false);
    },
  );

  it("is unavailable, and does not crash, when reading fails with something that is no error", async () => {
    const { storage, log } = setup(undefined, {
      readFile: async () => {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw undefined;
      },
    });
    expect(await storage.isAsyncEncryptionAvailable()).toBe(false);
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it("is unavailable when the key file cannot be read", async () => {
    const { storage, log } = setup(undefined, {
      readFile: async () => {
        throw failure("EACCES");
      },
    });
    expect(await storage.isAsyncEncryptionAvailable()).toBe(false);
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it("is unavailable when the key file cannot be created (a read-only mount)", async () => {
    const { storage, log } = setup(undefined, {
      writeFile: async () => {
        throw failure("EROFS");
      },
    });
    expect(await storage.isAsyncEncryptionAvailable()).toBe(false);
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it("uses the file another start created in the meantime", async () => {
    const { state } = fakeFs();
    let reads = 0;
    const { storage } = setup(undefined, {
      readFile: async () => {
        if (reads++ === 0) throw failure("ENOENT");
        return KEY_HEX;
      },
      writeFile: async () => {
        state.content = KEY_HEX;
        throw failure("EEXIST");
      },
    });
    const encrypted = await storage.encryptStringAsync("x");
    expect((await setup(KEY_HEX).storage.decryptStringAsync(encrypted)).result).toBe("x");
  });
});

describe("the encryption on real files (contract shared with the app)", () => {
  it.each(SAFE_STORAGE_CONTRACT)("$name", async ({ check }) => {
    const dir = await nodeFs.mkdtemp(path.join(tmpdir(), "glimmer-safe-storage-"));
    try {
      const safe = createFileSafeStorage({
        keyFile: path.join(dir, "secret.key"),
        fs: nodeFs,
        randomBytes,
        log: { warn: vi.fn() },
      });
      await check({ safe, dir });
    } finally {
      await nodeFs.rm(dir, { recursive: true, force: true });
    }
  });
});
