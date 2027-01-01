import { randomBytes } from "node:crypto";
import * as path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { KeyStore } from "../../../src/core/keyStore";
import type { SafeStorageLike } from "../../../src/core/keyStore";
import { STEAM_KEY_PATTERN } from "../../../src/sources/steam/model";
import { createFileSafeStorage } from "./fileSafeStorage";
import { seedSecrets } from "./secretSeed";
import type { SeedFs } from "./secretSeed";

const STEAM_KEY = "0123456789ABCDEF0123456789ABCDEF";
const DATA = path.join("/data");

/**
 * An error with a code, like the file system's.
 * @param code the code
 * @returns the error
 */
function failure(code: string): Error {
  return Object.assign(new Error(code), { code });
}

/**
 * An in-memory file system (the text files it holds are read as text, the secrets as bytes).
 * @param files the files it starts with
 * @returns the file system, its files and the files written
 */
function memoryFs(files: Record<string, string | Buffer> = {}) {
  const store = new Map<string, string | Buffer>(Object.entries(files));
  const writes: string[] = [];
  const fs = {
    readFile: async (file: string, encoding?: "utf8") => {
      const content = store.get(file);
      if (content === undefined) throw failure("ENOENT");
      if (encoding === "utf8") return content.toString();
      return Buffer.from(content);
    },
    writeFile: async (file: string, data: Buffer) => {
      writes.push(file);
      store.set(file, data);
    },
    rename: async (from: string, to: string) => {
      store.set(to, store.get(from) as Buffer);
      store.delete(from);
    },
    rm: async (file: string) => {
      store.delete(file);
    },
    stat: async (file: string) => {
      const content = store.get(file);
      if (content === undefined) throw failure("ENOENT");
      return { size: content.length, isFile: () => true };
    },
  } as unknown as SeedFs;
  return { fs, store, writes };
}

/**
 * Encryption with a key of its own, in memory.
 * @returns the encryption
 */
function safeStorage(): SafeStorageLike {
  return createFileSafeStorage({
    keyFile: "/key",
    fs: { readFile: async () => "ab".repeat(32), writeFile: async () => undefined },
    randomBytes,
    log: { warn: vi.fn() },
  });
}

/**
 * Run the seeding and give back what the stores hold.
 * @param env the environment
 * @param files the files that exist
 * @returns what was applied, the log, the Steam store and the file system
 */
async function run(env: Record<string, string | undefined>, files: Record<string, string | Buffer> = {}) {
  const memory = memoryFs(files);
  const log = { info: vi.fn(), warn: vi.fn() };
  const safe = safeStorage();
  const applied = await seedSecrets({ env, dataDir: DATA, safeStorage: safe, fs: memory.fs, log });
  const steam = new KeyStore(path.join(DATA, "steam-key.bin"), safe, memory.fs, STEAM_KEY_PATTERN);
  return { applied, log, steam, ...memory, safe };
}

describe("seedSecrets", () => {
  it("stores a secret that the environment gives, encrypted, where its module reads it", async () => {
    const { applied, steam, store } = await run({ STEAM_API_KEY: STEAM_KEY });
    expect(applied).toEqual(["STEAM_API_KEY"]);
    expect(await steam.load()).toBe(STEAM_KEY);
    expect(Buffer.from(store.get(path.join(DATA, "steam-key.bin")) as Buffer).includes(STEAM_KEY)).toBe(
      false,
    );
  });

  it("reads the file form, without its trailing newline, and prefers it", async () => {
    const { applied, steam } = await run(
      { STEAM_API_KEY: "F".repeat(32), STEAM_API_KEY_FILE: "/run/secrets/steam" },
      { "/run/secrets/steam": `${STEAM_KEY}\r\n` },
    );
    expect(applied).toEqual(["STEAM_API_KEY"]);
    expect(await steam.load()).toBe(STEAM_KEY);
  });

  it("ignores a variable that is empty or not given", async () => {
    const { applied, log } = await run({ STEAM_API_KEY: "", PIHOLE_PASSWORD: undefined });
    expect(applied).toEqual([]);
    expect(log.info).not.toHaveBeenCalled();
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("skips a file that cannot be read and names the variable, not the path", async () => {
    const { applied, log } = await run({ STEAM_API_KEY_FILE: "/run/secrets/missing" });
    expect(applied).toEqual([]);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(String(log.warn.mock.calls[0]?.[0])).toContain("STEAM_API_KEY_FILE");
    expect(String(log.warn.mock.calls[0]?.[0])).not.toContain("/run");
    expect(String(log.warn.mock.calls[0]?.[0])).toContain("ENOENT");
  });

  it("skips a value in the wrong format and never logs it", async () => {
    const { applied, log, store } = await run({ STEAM_API_KEY: "not-a-key" });
    expect(applied).toEqual([]);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.warn.mock.calls)).not.toContain("not-a-key");
    expect(store.size).toBe(0);
  });

  it("replaces a stored value, and leaves the file alone when the value is the same", async () => {
    const first = await run({ STEAM_API_KEY: STEAM_KEY });
    const stored = first.store.get(path.join(DATA, "steam-key.bin")) as Buffer;
    const memory = memoryFs({ [path.join(DATA, "steam-key.bin")]: stored });
    const options = {
      dataDir: DATA,
      safeStorage: first.safe,
      fs: memory.fs,
      log: { info: vi.fn(), warn: vi.fn() },
    };
    await seedSecrets({ ...options, env: { STEAM_API_KEY: STEAM_KEY } });
    expect(memory.writes).toEqual([]);
    await seedSecrets({ ...options, env: { STEAM_API_KEY: "A".repeat(32) } });
    expect(memory.writes.length).toBeGreaterThan(0);
    const steam = new KeyStore(path.join(DATA, "steam-key.bin"), first.safe, memory.fs, STEAM_KEY_PATTERN);
    expect(await steam.load()).toBe("A".repeat(32));
  });

  it("replaces a stored secret it cannot read, and says so without a warning", async () => {
    const { applied, log, steam } = await run(
      { STEAM_API_KEY: STEAM_KEY },
      { [path.join(DATA, "steam-key.bin")]: Buffer.from("garbage") },
    );
    expect(applied).toEqual(["STEAM_API_KEY"]);
    expect(await steam.load()).toBe(STEAM_KEY);
    expect(log.warn).not.toHaveBeenCalled();
    expect(log.info).toHaveBeenCalledWith(expect.stringContaining("decrypt"));
  });

  it("warns when secrets cannot be stored", async () => {
    const memory = memoryFs();
    const log = { info: vi.fn(), warn: vi.fn() };
    const none: SafeStorageLike = {
      isAsyncEncryptionAvailable: async () => false,
      encryptStringAsync: async () => {
        throw new Error("no");
      },
      decryptStringAsync: async () => {
        throw new Error("no");
      },
    };
    const applied = await seedSecrets({
      env: { STEAM_API_KEY: STEAM_KEY },
      dataDir: DATA,
      safeStorage: none,
      fs: memory.fs,
      log,
    });
    expect(applied).toEqual([]);
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it("names the variable and no path when the store cannot be written", async () => {
    const memory = memoryFs();
    const log = { info: vi.fn(), warn: vi.fn() };
    const fs = {
      ...memory.fs,
      writeFile: async () => {
        throw new Error("EROFS: read-only file system, open '/data/steam-key.bin.tmp'");
      },
    } as SeedFs;
    const applied = await seedSecrets({
      env: { STEAM_API_KEY: STEAM_KEY },
      dataDir: DATA,
      safeStorage: safeStorage(),
      fs,
      log,
    });
    expect(applied).toEqual([]);
    const warning = String(log.warn.mock.calls[0]?.[0]);
    expect(warning).toContain("STEAM_API_KEY");
    expect(warning).toContain("EROFS");
    expect(warning).not.toContain("/data");
    expect(warning).not.toContain(STEAM_KEY);
  });

  it.each([
    ["STEAM_API_KEY", "steam-key.bin", STEAM_KEY],
    ["OPENROUTER_API_KEY", "openrouter-key.bin", `sk-or-${"a".repeat(20)}`],
    ["UNRAID_API_KEY", "unraid-key.bin", "unraid-key-1234"],
    ["DISCORD_BOT_TOKEN", "discord-token.bin", `${"A".repeat(20)}.${"b".repeat(6)}.${"C".repeat(30)}`],
    ["PIHOLE_PASSWORD", "pihole-password.bin", "a pi-hole password"],
    ["LHM_LOGIN", "lhm-login.bin", "user:secret"],
    ["BESZEL_LOGIN", "beszel-login.bin", "me@example.test:secret"],
    ["ADGUARDHOME_LOGIN", "adguardhome-login.bin", "admin:p:w"],
  ])("stores %s encrypted in %s, where its module reads it", async (variable, file, value) => {
    const { applied, store, safe, log } = await run({ [variable]: value });
    expect(applied).toEqual([variable]);
    expect(log.warn).not.toHaveBeenCalled();
    expect([...store.keys()]).toEqual([path.join(DATA, file)]);
    const stored = store.get(path.join(DATA, file)) as Buffer;
    expect((await safe.decryptStringAsync(stored)).result).toBe(value);
  });

  it("reports what it applied, by name, and nothing when nothing was applied", async () => {
    const { log } = await run({ STEAM_API_KEY: STEAM_KEY, PIHOLE_PASSWORD: "secret-password" });
    expect(log.info).toHaveBeenCalledTimes(1);
    const message = String(log.info.mock.calls[0]?.[0]);
    expect(message).toContain("STEAM_API_KEY");
    expect(message).toContain("PIHOLE_PASSWORD");
    expect(message).not.toContain("secret-password");
    // The names stand apart from each other.
    expect(message).not.toContain("STEAM_API_KEYPIHOLE_PASSWORD");
  });

  it("names the variable in the warning, whatever went wrong with it", async () => {
    const wrongFormat = await run({ STEAM_API_KEY: "not-a-key" });
    expect(String(wrongFormat.log.warn.mock.calls[0]?.[0])).toContain("STEAM_API_KEY");
  });

  it("trims the path of the file form, and ignores a blank one", async () => {
    const padded = await run(
      { STEAM_API_KEY_FILE: "  /run/secrets/steam  " },
      { "/run/secrets/steam": STEAM_KEY },
    );
    expect(padded.applied).toEqual(["STEAM_API_KEY"]);
    const blank = await run({ STEAM_API_KEY_FILE: "   ", STEAM_API_KEY: STEAM_KEY });
    expect(blank.applied).toEqual(["STEAM_API_KEY"]);
    expect(blank.log.warn).not.toHaveBeenCalled();
  });

  it("strips only the trailing newline of a secret file, not a line break inside it", async () => {
    const { applied, store } = await run(
      { STEAM_API_KEY_FILE: "/run/secrets/steam" },
      { "/run/secrets/steam": `${STEAM_KEY.slice(0, 16)}\n${STEAM_KEY.slice(16)}` },
    );
    expect(applied).toEqual([]);
    expect(store.has(path.join(DATA, "steam-key.bin"))).toBe(false);
  });
});
