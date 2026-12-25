/**
 * What is stored of the PIN: never the PIN itself, only its scrypt hash with a random salt, the cost of the hash and the
 * number of digits (the login window draws as many fields). The record is encrypted on top of that (`KeyStore`): a hash
 * of so few digits can be tried out by anybody who has both the file and the key.
 */

import { createHash, scryptSync, timingSafeEqual } from "node:crypto";
import { PIN_MAX_DIGITS, PIN_MIN_DIGITS } from "./pinRules";

/** The cost of a new hash as a power of two: about 0.1 s and 32 MB for one PIN. */
export const PIN_HASH_COST = 15;

const SALT_BYTES = 16;
const HASH_BYTES = 32;
const BLOCK_SIZE = 8;

/** A record: format, cost, digits, salt and hash. */
export const PIN_RECORD_PATTERN = new RegExp(
  `^1:([1-9]|1[0-9]):([${PIN_MIN_DIGITS}-${PIN_MAX_DIGITS}]):([0-9a-f]{${SALT_BYTES * 2}}):([0-9a-f]{${HASH_BYTES * 2}})$`,
);

/** A PIN as it is kept in memory and in the file. */
export interface PinRecord {
  /** The record as text, as it is stored. */
  readonly text: string;
  /** The number of digits. */
  readonly digits: number;
  /** Names this PIN without telling anything about it; it changes with every new PIN. */
  readonly id: string;
}

/**
 * Derive the hash of a PIN.
 * @param pin the PIN
 * @param salt the salt
 * @param cost the cost as a power of two
 * @returns the hash
 */
function derive(pin: string, salt: Buffer, cost: number): Buffer {
  const N = 2 ** cost;
  // Node refuses more than 32 MB by default; the hash needs 128 * N * r bytes and a little more.
  const maxmem = 128 * N * BLOCK_SIZE + 2 ** 20;
  return scryptSync(pin, salt, HASH_BYTES, { N, r: BLOCK_SIZE, p: 1, maxmem });
}

/**
 * Make the record of a new PIN.
 * @param pin the PIN (checked against `PIN_PATTERN` by the caller)
 * @param randomBytes the random source
 * @param cost the cost of the hash as a power of two
 * @returns the record
 */
export function createPinRecord(
  pin: string,
  randomBytes: (size: number) => Buffer,
  cost = PIN_HASH_COST,
): PinRecord {
  const salt = randomBytes(SALT_BYTES);
  const hash = derive(pin, salt, cost);
  return parsePinRecord(`1:${cost}:${pin.length}:${salt.toString("hex")}:${hash.toString("hex")}`);
}

/**
 * Read a stored record.
 * @param text the record; it matches `PIN_RECORD_PATTERN` (`KeyStore` has checked it)
 * @returns the record
 */
export function parsePinRecord(text: string): PinRecord {
  const [, , digits, salt] = text.split(":") as [string, string, string, string, string];
  return { text, digits: Number(digits), id: createHash("sha256").update(salt).digest("hex").slice(0, 8) };
}

/**
 * Whether a PIN is the stored one. It runs to the end in one go, so the count of the wrong ones cannot be overtaken by
 * a second request.
 * @param record the stored record
 * @param pin the PIN that was entered
 * @returns true for the right PIN
 */
export function isPin(record: PinRecord, pin: string): boolean {
  const [, cost, , salt, hash] = record.text.split(":") as [string, string, string, string, string];
  return timingSafeEqual(derive(pin, Buffer.from(salt, "hex"), Number(cost)), Buffer.from(hash, "hex"));
}
