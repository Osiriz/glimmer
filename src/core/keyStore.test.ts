import { describe, expect, it } from "vitest";
import type { MessageKey } from "../shared/i18n/messages";
import { t } from "../shared/i18n/translate";
import { KeyStore } from "./keyStore";
import type { KeyFileSystem, SafeStorageLike } from "./keyStore";

const KEY = "0123456789abcdef0123456789ABCDEF";
const PATTERN = /^[0-9A-Fa-f]{32}$/;

function errno(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(code), { code });
}

function setup(options: { available?: boolean; decryptFails?: boolean; label?: MessageKey } = {}) {
  const unreadable: string[] = [];
  const files = new Map<string, Buffer>();
  const writes: string[] = [];
  let reads = 0;
  const safe: SafeStorageLike = {
    isAsyncEncryptionAvailable: () => Promise.resolve(options.available ?? true),
    encryptStringAsync: (plain) => Promise.resolve(Buffer.from(`enc:${plain}`)),
    decryptStringAsync: (data) => {
      if (options.decryptFails) return Promise.reject(new Error("cannot decrypt"));
      return Promise.resolve({ result: data.toString().replace(/^enc:/, "") });
    },
  };
  const fs: KeyFileSystem = {
    readFile: (file) => {
      reads++;
      const data = files.get(file);
      return data ? Promise.resolve(data) : Promise.reject(errno("ENOENT"));
    },
    writeFile: (file, data) => {
      writes.push(file);
      files.set(file, data);
      return Promise.resolve();
    },
    rename: (from, to) => {
      files.set(to, files.get(from)!);
      files.delete(from);
      return Promise.resolve();
    },
    rm: (file) => {
      files.delete(file);
      return Promise.resolve();
    },
  };
  return {
    store: new KeyStore("key.bin", safe, fs, PATTERN, options.label, (reason) => unreadable.push(reason)),
    fs,
    unreadable,
    files,
    writes,
    reads: () => reads,
  };
}

/**
 * A store whose first readFile stays pending until release() is called.
 * @param content what the file holds, or null when it does not exist
 * @returns the store, the release function and the read counter
 */
function gated(content: Buffer | null) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let reads = 0;
  const files = new Map<string, Buffer>();
  const store = new KeyStore(
    "key.bin",
    {
      isAsyncEncryptionAvailable: () => Promise.resolve(true),
      encryptStringAsync: (s) => Promise.resolve(Buffer.from(s)),
      decryptStringAsync: (b) => Promise.resolve({ result: b.toString() }),
    },
    {
      readFile: async () => {
        reads++;
        await gate;
        if (!content) throw errno("ENOENT");
        return content;
      },
      writeFile: (f, d) => {
        files.set(f, d);
        return Promise.resolve();
      },
      rename: (from, to) => {
        files.set(to, files.get(from)!);
        files.delete(from);
        return Promise.resolve();
      },
      rm: (f) => {
        files.delete(f);
        return Promise.resolve();
      },
    },
    PATTERN,
  );
  return { store, release, reads: () => reads };
}

describe("KeyStore", () => {
  it("has no key initially", async () => {
    const { store } = setup();
    expect(await store.load()).toBeNull();
    expect(await store.status()).toEqual({ hasKey: false, encryptionAvailable: true });
  });

  it("stores the key encrypted (never in plain text) and reads it back", async () => {
    const { store, files } = setup();
    await store.save(KEY);
    expect(files.get("key.bin")!.toString()).not.toBe(KEY);
    expect(files.get("key.bin")!.toString()).toBe(`enc:${KEY}`);
    expect(await store.load()).toBe(KEY);
    expect(await store.status()).toEqual({ hasKey: true, encryptionAvailable: true });
  });

  it("a new store instance decrypts the persisted file", async () => {
    const first = setup();
    await first.store.save(KEY);
    const second = new KeyStore(
      "key.bin",
      {
        isAsyncEncryptionAvailable: () => Promise.resolve(true),
        encryptStringAsync: (s) => Promise.resolve(Buffer.from(s)),
        decryptStringAsync: (b) => Promise.resolve({ result: b.toString().replace(/^enc:/, "") }),
      },
      {
        readFile: (f) => Promise.resolve(first.files.get(f)!),
        writeFile: () => Promise.resolve(),
        rename: () => Promise.resolve(),
        rm: () => Promise.resolve(),
      },
      PATTERN,
    );
    expect(await second.load()).toBe(KEY);
  });

  it("caches the loaded key (one file read)", async () => {
    const { store, reads } = setup();
    expect(await store.load()).toBeNull();
    expect(await store.load()).toBeNull();
    expect(reads()).toBe(1);
  });

  it("rejects malformed keys", async () => {
    const { store, files } = setup();
    await expect(store.save("short")).rejects.toThrow();
    expect(files.size).toBe(0);
  });

  it("refuses to store the key when encryption is unavailable", async () => {
    const { store, files } = setup({ available: false });
    await expect(store.save(KEY)).rejects.toThrow();
    expect(files.size).toBe(0);
    expect(await store.status()).toEqual({ hasKey: false, encryptionAvailable: false });
  });

  it("clear() removes the key", async () => {
    const { store, files } = setup();
    await store.save(KEY);
    await store.clear();
    expect(files.size).toBe(0);
    expect(await store.load()).toBeNull();
  });

  it("treats an undecryptable file as no key, but retries on the next call", async () => {
    const { store, files, reads } = setup({ decryptFails: true });
    files.set("key.bin", Buffer.from("garbage"));
    expect(await store.load()).toBeNull();
    expect(await store.load()).toBeNull();
    expect(reads()).toBe(2);
  });

  it("treats a decrypted non-key payload as no key for good", async () => {
    const { store, files, reads } = setup();
    files.set("key.bin", Buffer.from("enc:not-a-key"));
    expect(await store.load()).toBeNull();
    expect(await store.load()).toBeNull();
    expect(reads()).toBe(1);
  });

  it("does not cache a transient read error (locked file) and finds the key later", async () => {
    let calls = 0;
    const store = new KeyStore(
      "key.bin",
      {
        isAsyncEncryptionAvailable: () => Promise.resolve(true),
        encryptStringAsync: (s) => Promise.resolve(Buffer.from(s)),
        decryptStringAsync: (b) => Promise.resolve({ result: b.toString() }),
      },
      {
        readFile: () => (++calls === 1 ? Promise.reject(errno("EBUSY")) : Promise.resolve(Buffer.from(KEY))),
        writeFile: () => Promise.resolve(),
        rename: () => Promise.resolve(),
        rm: () => Promise.resolve(),
      },
      PATTERN,
    );
    expect(await store.load()).toBeNull();
    expect(await store.load()).toBe(KEY);
    expect(await store.load()).toBe(KEY);
    expect(calls).toBe(2);
  });

  describe("concurrent access", () => {
    it("a second load() during an in-flight load shares it and sees the stored key", async () => {
      const { store, release, reads } = gated(Buffer.from(KEY));
      const first = store.load();
      const second = store.load();
      release();
      expect(await first).toBe(KEY);
      expect(await second).toBe(KEY);
      expect(reads()).toBe(1);
    });

    it("a save() during an in-flight load is not overwritten by the stale load result", async () => {
      const { store, release } = gated(null);
      const pending = store.load();
      await store.save(KEY);
      release();
      expect(await pending).toBe(KEY);
      expect(await store.load()).toBe(KEY);
    });

    it("a clear() during an in-flight load is not overwritten by the stale load result", async () => {
      const { store, release } = gated(Buffer.from(KEY));
      const pending = store.load();
      await store.clear();
      release();
      expect(await pending).toBeNull();
      expect(await store.load()).toBeNull();
    });
  });

  it("writes atomically: temp file, then rename over the target", async () => {
    const { store, files, writes } = setup();
    await store.save(KEY);
    expect(writes).toEqual(["key.bin.tmp"]);
    expect([...files.keys()]).toEqual(["key.bin"]);
  });

  it("names the configured label in the error messages", async () => {
    const token = setup({ label: "secret.botToken" });
    await expect(token.store.save("short")).rejects.toThrow(t("secret.botToken"));
    const unavailable = setup({ label: "secret.botToken", available: false });
    await expect(unavailable.store.save(KEY)).rejects.toThrow(t("secret.botToken"));
  });

  it("names the default label API key in the error messages", async () => {
    const { store } = setup({ available: false });
    await expect(store.save("short")).rejects.toThrow(t("secret.apiKey"));
    await expect(store.save(KEY)).rejects.toThrow(t("secret.apiKey"));
  });

  it("reports a malformed key and unavailable encryption differently", async () => {
    const malformed = await setup()
      .store.save("short")
      .catch((error: Error) => error.message);
    const unavailable = await setup({ available: false })
      .store.save(KEY)
      .catch((error: Error) => error.message);
    expect(malformed).not.toBe(unavailable);
  });
});

/**
 * A promise that is resolved from outside.
 * @returns the promise and its resolver
 */
function latch(): { promise: Promise<void>; open: () => void } {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

describe("KeyStore edge cases", () => {
  it("copes with a read that rejects without an error object, and retries later", async () => {
    let calls = 0;
    const store = new KeyStore(
      "key.bin",
      {
        isAsyncEncryptionAvailable: () => Promise.resolve(true),
        encryptStringAsync: (s) => Promise.resolve(Buffer.from(s)),
        decryptStringAsync: (b) => Promise.resolve({ result: b.toString() }),
      },
      {
        readFile: () => (++calls === 1 ? Promise.reject(undefined) : Promise.resolve(Buffer.from(KEY))),
        writeFile: () => Promise.resolve(),
        rename: () => Promise.resolve(),
        rm: () => Promise.resolve(),
      },
      PATTERN,
    );
    expect(await store.load()).toBeNull();
    expect(await store.load()).toBe(KEY);
  });

  it("deletes the file with force, so a missing file is no error", async () => {
    const options: unknown[] = [];
    const store = new KeyStore(
      "key.bin",
      {
        isAsyncEncryptionAvailable: () => Promise.resolve(true),
        encryptStringAsync: (s) => Promise.resolve(Buffer.from(s)),
        decryptStringAsync: (b) => Promise.resolve({ result: b.toString() }),
      },
      {
        readFile: () => Promise.reject(errno("ENOENT")),
        writeFile: () => Promise.resolve(),
        rename: () => Promise.resolve(),
        rm: (_file, rmOptions) => {
          options.push(rmOptions);
          return Promise.resolve();
        },
      },
      PATTERN,
    );
    await store.clear();
    expect(options).toEqual([{ force: true }]);
  });

  it("a load that started while a save was running does not wipe the saved key afterwards", async () => {
    const renaming = latch();
    const renameStarted = latch();
    const reading = latch();
    const store = new KeyStore(
      "key.bin",
      {
        isAsyncEncryptionAvailable: () => Promise.resolve(true),
        encryptStringAsync: (s) => Promise.resolve(Buffer.from(s)),
        decryptStringAsync: (b) => Promise.resolve({ result: b.toString() }),
      },
      {
        readFile: async () => {
          await reading.promise;
          throw errno("ENOENT");
        },
        writeFile: () => Promise.resolve(),
        rename: async () => {
          renameStarted.open();
          await renaming.promise;
        },
        rm: () => Promise.resolve(),
      },
      PATTERN,
    );
    const saving = store.save(KEY);
    await renameStarted.promise;
    const loading = store.load(); // reads while the save is still running
    renaming.open();
    await saving;
    reading.open();
    expect(await loading).toBe(KEY);
    expect(await store.load()).toBe(KEY);
  });
});

describe("saves and clears in a row", () => {
  it("a clear() called while a save() is still writing wins, as the last call", async () => {
    const s = setup();
    const saving = s.store.save(KEY);
    const clearing = s.store.clear();
    await Promise.all([saving, clearing]);
    expect(s.files.has("key.bin")).toBe(false);
    expect(await s.store.load()).toBeNull();
  });

  it("two saves at once do not trip over the shared temp file; the last one wins", async () => {
    const s = setup();
    const other = "fedcba9876543210FEDCBA9876543210";
    await Promise.all([s.store.save(KEY), s.store.save(other)]);
    expect(s.files.get("key.bin")?.toString()).toBe(`enc:${other}`);
    expect(s.files.has("key.bin.tmp")).toBe(false);
  });

  it("a failed save does not block the next one", async () => {
    let available = false;
    const store = new KeyStore(
      "key.bin",
      {
        isAsyncEncryptionAvailable: () => Promise.resolve(available),
        encryptStringAsync: (plain) => Promise.resolve(Buffer.from(plain)),
        decryptStringAsync: (data) => Promise.resolve({ result: data.toString() }),
      },
      {
        readFile: () => Promise.reject(errno("ENOENT")),
        writeFile: () => Promise.resolve(),
        rename: () => Promise.resolve(),
        rm: () => Promise.resolve(),
      },
      PATTERN,
    );
    await expect(store.save(KEY)).rejects.toThrow();
    available = true;
    await expect(store.save(KEY)).resolves.toBeUndefined();
    expect(await store.load()).toBe(KEY);
  });
});

describe("a stored secret that cannot be used", () => {
  it("is told once, with the reason", async () => {
    const broken = setup({ decryptFails: true });
    broken.files.set("key.bin", Buffer.from("x"));
    expect(await broken.store.load()).toBeNull();
    expect(await broken.store.load()).toBeNull();
    expect(broken.unreadable).toEqual(["decrypt"]);

    const wrong = setup();
    wrong.files.set("key.bin", Buffer.from("enc:nonsense"));
    await wrong.store.load();
    expect(wrong.unreadable).toEqual(["format"]);
  });

  it("is told again after it worked, and a missing file is normal", async () => {
    const missing = setup();
    await missing.store.load();
    expect(missing.unreadable).toEqual([]);

    const locked = setup();
    locked.files.set("key.bin", Buffer.from("x"));
    const read = locked.fs.readFile;
    locked.fs.readFile = () => Promise.reject(errno("EBUSY"));
    await locked.store.load();
    locked.fs.readFile = () => Promise.reject(errno("EACCES"));
    await locked.store.load();
    expect(locked.unreadable).toEqual(["EBUSY", "EACCES"]);
    locked.files.set("key.bin", Buffer.from(`enc:${KEY}`));
    locked.fs.readFile = read;
    expect(await locked.store.load()).toBe(KEY);
    // Nothing more to tell now that it works.
    expect(locked.unreadable).toEqual(["EBUSY", "EACCES"]);
  });

  it("needs nobody who listens", async () => {
    const { fs, files } = setup();
    files.set("key.bin", Buffer.from("x"));
    const safe = {
      isAsyncEncryptionAvailable: () => Promise.resolve(true),
      encryptStringAsync: (plain: string) => Promise.resolve(Buffer.from(plain)),
      decryptStringAsync: () => Promise.reject(new Error("cannot decrypt")),
    };
    expect(await new KeyStore("key.bin", safe, fs, PATTERN).load()).toBeNull();
  });
});

describe("a load while the key is being deleted", () => {
  it("does not bring the deleted key back", async () => {
    const removing = latch();
    const { store, fs, files } = setup();
    files.set("key.bin", Buffer.from(`enc:${KEY}`));
    const remove = fs.rm;
    fs.rm = async (file, options) => {
      await removing.promise;
      await remove(file, options);
    };
    const clearing = store.clear();
    await new Promise((resolve) => setTimeout(resolve));
    // Reads the file before it is gone.
    const loading = store.load();
    await loading;
    removing.open();
    await clearing;
    expect(await store.load()).toBeNull();
  });
});
