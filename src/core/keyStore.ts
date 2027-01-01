/**
 * Persists one secret (the Steam Web API key, the Unraid API key) encrypted with
 * the OS credential store (Electron safeStorage: DPAPI on Windows). The secret
 * never leaves the main process: the renderer can store or delete it but never
 * read it back.
 *
 * If encryption is unavailable the secret is NOT stored in plain text.
 */

import type { MessageKey } from "../shared/i18n/messages";
import { t } from "../shared/i18n/translate";
import { errorCode } from "./security";

/** Whether a secret exists and whether it could be stored (no secrets). */
export interface KeyStatus {
  readonly hasKey: boolean;
  readonly encryptionAvailable: boolean;
}

/** The part of Electron's safeStorage the store uses (the async API; the sync one is deprecated). */
export interface SafeStorageLike {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  encryptStringAsync(plain: string): Promise<Buffer>;
  decryptStringAsync(encrypted: Buffer): Promise<{ readonly result: string }>;
}

/** The part of fs/promises the store uses. */
export interface KeyFileSystem {
  readFile(file: string): Promise<Buffer>;
  writeFile(file: string, data: Buffer): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  rm(file: string, options: { force: boolean }): Promise<void>;
}

/**
 * Told why a stored secret cannot be used, once per change: the code of the file error, `decrypt` (another account or
 * a lost key file) or `format`. Without it, the app only seems to have no secret.
 */
export type UnreadableSecret = (reason: string) => void;

/** Encrypted secret file. */
export class KeyStore {
  private readonly file: string;
  private readonly safe: SafeStorageLike;
  private readonly fs: KeyFileSystem;
  private readonly pattern: RegExp;
  private readonly label: MessageKey;
  private readonly onUnreadable: UnreadableSecret | undefined;
  private lastUnreadable: string | null = null;
  /** undefined = not read yet (or last read failed transiently), null = known to have no key. */
  private cached: string | null | undefined;
  private loading: Promise<string | null> | undefined;
  /** Bumped by every save/clear so a stale in-flight load never overwrites them. */
  private generation = 0;
  /** Saves and clears run one after the other: a clear that overtook a save's file write would be undone by
   *  its rename, and two saves would share the temp file. */
  private writes: Promise<void> = Promise.resolve();

  /**
   * @param file path of the encrypted file
   * @param safe Electron's safeStorage (or a stand-in)
   * @param fs the file system functions
   * @param pattern the format a valid secret must match (stored and loaded values are checked)
   * @param label what the secret is called in error messages
   * @param onUnreadable told when a stored secret cannot be used
   */
  constructor(
    file: string,
    safe: SafeStorageLike,
    fs: KeyFileSystem,
    pattern: RegExp,
    label: MessageKey = "secret.apiKey",
    onUnreadable?: UnreadableSecret,
  ) {
    this.file = file;
    this.safe = safe;
    this.fs = fs;
    this.pattern = pattern;
    this.label = label;
    this.onUnreadable = onUnreadable;
  }

  /**
   * Load the key (cached after the first conclusive read; concurrent calls share one read).
   * @returns the key, or null when none is stored or the file is unreadable/corrupt
   */
  async load(): Promise<string | null> {
    if (this.cached !== undefined) return this.cached;
    this.loading ??= this.read().finally(() => {
      this.loading = undefined;
    });
    return this.loading;
  }

  /**
   * Read and decrypt the file once. A missing file or a non-matching payload is cached as
   * "no key"; other errors (locked file, transient decrypt failure) are not, so the next load retries.
   * @returns the key, or null
   */
  private async read(): Promise<string | null> {
    const generation = this.generation;
    let key: string | null = null;
    let conclusive = true;
    let unreadable: string | null = null;
    let encrypted: Buffer | undefined;
    try {
      encrypted = await this.fs.readFile(this.file);
      const { result: plain } = await this.safe.decryptStringAsync(encrypted);
      if (this.pattern.test(plain)) key = plain;
      else unreadable = "format";
    } catch (error) {
      const code = errorCode(error);
      conclusive = encrypted === undefined && code === "ENOENT";
      if (!conclusive) unreadable = encrypted === undefined ? code : "decrypt";
    }
    // A save/clear ran meanwhile: its result wins over this stale read.
    if (generation !== this.generation) return this.cached ?? null;
    if (conclusive) this.cached = key;
    if (unreadable !== null && unreadable !== this.lastUnreadable) this.onUnreadable?.(unreadable);
    this.lastUnreadable = unreadable;
    return key;
  }

  /**
   * Encrypt and store a secret (atomically: temp file, then rename), after any save or clear before it.
   * @param key the secret
   * @returns resolves once the secret is stored
   * @throws Error when the key is malformed or encryption is unavailable
   */
  async save(key: string): Promise<void> {
    if (!this.pattern.test(key)) throw new Error(t("error.invalidSecret", { label: t(this.label) }));
    return this.queued(() => this.write(key));
  }

  /**
   * Run a save or clear after the ones before it (whether they failed or not).
   * @param operation the file operation
   * @returns the operation's result
   */
  private queued(operation: () => Promise<void>): Promise<void> {
    const result = this.writes.then(operation);
    this.writes = result.catch(() => undefined);
    return result;
  }

  /**
   * Encrypt and store a validated secret.
   * @param key the secret
   * @throws Error when encryption is unavailable
   */
  private async write(key: string): Promise<void> {
    if (!(await this.safe.isAsyncEncryptionAvailable())) {
      throw new Error(t("error.noEncryption", { label: t(this.label) }));
    }
    this.generation++;
    try {
      const tmp = `${this.file}.tmp`;
      await this.fs.writeFile(tmp, await this.safe.encryptStringAsync(key));
      await this.fs.rename(tmp, this.file);
      this.cached = key;
    } finally {
      this.generation++;
    }
  }

  /**
   * Delete the stored key.
   * @returns resolves once the file is gone
   */
  clear(): Promise<void> {
    return this.queued(() => this.remove());
  }

  /** Delete the file (queued after earlier saves). */
  private async remove(): Promise<void> {
    this.generation++;
    // A load from here on gets this answer, so only one that began before has a file read to throw away.
    this.cached = null;
    await this.fs.rm(this.file, { force: true });
  }

  /**
   * Whether a key exists and whether it could be stored (no secrets).
   * @returns the status for the renderer
   */
  async status(): Promise<KeyStatus> {
    return {
      hasKey: (await this.load()) !== null,
      encryptionAvailable: await this.safe.isAsyncEncryptionAvailable(),
    };
  }
}
