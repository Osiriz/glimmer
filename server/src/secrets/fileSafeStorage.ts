/**
 * The server's `SafeStorageLike`: AES-256-GCM with a random 96-bit IV per write and a
 * key from a key file, in place of Electron's `safeStorage` (DPAPI). `KeyStore` of the exe uses it unchanged.
 *
 * The key file holds 64 hexadecimal characters (`openssl rand -hex 32`). It is `SECRET_KEY_FILE` when given (a Docker
 * secret outside `/data`, so a backup of the volume does not hold key and ciphertext together), otherwise
 * `/data/secret.key`, created with mode 0600 on first use. A given file that does not exist is created as well; when it
 * cannot be (a read-only mount), encryption is not available and `KeyStore` refuses to store, as it always does.
 *
 * This protects against casual reading of the data folder (backups, copies), not against someone who holds the
 * volume and the key.
 */

import { createCipheriv, createDecipheriv } from "node:crypto";
import type { SafeStorageLike } from "../../../src/core/keyStore";
import { errorCode } from "../../../src/core/security";

/** Version byte in front of every encrypted value, so the format can change later. */
const FORMAT_VERSION = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const HEADER_BYTES = 1 + IV_BYTES + TAG_BYTES;

/** Owner only. */
export const SECRET_FILE_MODE = 0o600;

/** The part of fs/promises the key file needs. */
export interface KeyFileFs {
  readFile(file: string, encoding: "utf8"): Promise<string>;
  /** Called with the `wx` flag: an existing file is never overwritten. */
  writeFile(file: string, data: string, options: { mode: number; flag: "wx" }): Promise<void>;
}

/** What {@link createFileSafeStorage} needs. */
export interface FileSafeStorageOptions {
  /** The key file. */
  readonly keyFile: string;
  readonly fs: KeyFileFs;
  /** Random bytes (`crypto.randomBytes`). */
  readonly randomBytes: (size: number) => Buffer;
  /** Whether secrets are stored already: then a missing key file is a lost one. */
  readonly hasSecrets?: () => Promise<boolean>;
  /** Where a key file that cannot be used is reported (once), and a lost one. */
  readonly log: { warn(message: string): void };
}

/**
 * Parse the content of a key file.
 * @param text the file content
 * @returns the key, or null when it is not 64 hexadecimal characters
 */
function parseKey(text: string): Buffer | null {
  const hex = text.trim();
  return /^[0-9a-fA-F]{64}$/.test(hex) ? Buffer.from(hex, "hex") : null;
}

/**
 * Build the file-based encryption.
 * @param options the key file, the file system, the random source and the log
 * @returns the encryption `KeyStore` takes
 */
export function createFileSafeStorage(options: FileSafeStorageOptions): SafeStorageLike {
  let key: Buffer | null = null;
  let reported = false;

  /**
   * Report a key file that cannot be used, once.
   * @param reason what is wrong (no path, no key)
   */
  const report = (reason: string): void => {
    if (reported) return;
    reported = true;
    options.log.warn(`Secrets cannot be stored: ${reason}`);
  };

  /**
   * Read the key, creating the file when it does not exist.
   * @returns the key, or null when there is none to use
   */
  const loadKey = async (): Promise<Buffer | null> => {
    if (key) return key;
    let text: string;
    try {
      text = await options.fs.readFile(options.keyFile, "utf8");
    } catch (error) {
      if (errorCode(error) !== "ENOENT") {
        report(`the key file cannot be read (${errorCode(error)}).`);
        return null;
      }
      text = options.randomBytes(KEY_BYTES).toString("hex");
      try {
        await options.fs.writeFile(options.keyFile, `${text}\n`, { mode: SECRET_FILE_MODE, flag: "wx" });
      } catch (writeError) {
        // Another start created it first: use that one.
        if (errorCode(writeError) !== "EEXIST") {
          report(`the key file cannot be created (${errorCode(writeError)}).`);
          return null;
        }
        return loadKey();
      }
      if (await options.hasSecrets?.()) {
        options.log.warn(
          "The key file of the secrets was missing and a new one was created: secrets stored before cannot be read any more. Put the old secret.key back, or enter them again on the page.",
        );
      }
    }
    key = parseKey(text);
    if (!key) report("the key file does not hold 64 hexadecimal characters.");
    return key;
  };

  return {
    isAsyncEncryptionAvailable: async () => (await loadKey()) !== null,
    encryptStringAsync: async (plain) => {
      const secretKey = await loadKey();
      if (!secretKey) throw new Error("The secret key is not available.");
      const iv = options.randomBytes(IV_BYTES);
      const cipher = createCipheriv("aes-256-gcm", secretKey, iv);
      const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
      return Buffer.concat([Buffer.from([FORMAT_VERSION]), iv, cipher.getAuthTag(), body]);
    },
    decryptStringAsync: async (encrypted) => {
      const secretKey = await loadKey();
      if (!secretKey) throw new Error("The secret key is not available.");
      if (encrypted.length < HEADER_BYTES || encrypted[0] !== FORMAT_VERSION) {
        throw new Error("The stored secret has an unknown format.");
      }
      const iv = encrypted.subarray(1, 1 + IV_BYTES);
      const tag = encrypted.subarray(1 + IV_BYTES, HEADER_BYTES);
      const decipher = createDecipheriv("aes-256-gcm", secretKey, iv);
      decipher.setAuthTag(tag);
      // A wrong key or a changed file fails here (GCM checks the tag).
      const plain = Buffer.concat([decipher.update(encrypted.subarray(HEADER_BYTES)), decipher.final()]);
      return { result: plain.toString("utf8") };
    },
  };
}
