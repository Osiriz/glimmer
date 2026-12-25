/**
 * Where the addresses and the imported files of the calendars are kept: one encrypted file per calendar in the data
 * folder, named after the id of the calendar in the settings. Both are treated as secrets: the address of a private
 * calendar opens all of it, and a file is personal data. Nothing here answers with them outside the host.
 */

import * as crypto from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { errorCode } from "../../../core/security";
import { KeyStore } from "../../../core/keyStore";
import type { UnreadableSecret } from "../../../core/keyStore";
import type { SourceEnvironment } from "../../../sourcekit/host/sourceEnvironment";

/** What is stored for a calendar: its normalized address or the text of its file. */
export interface StoredCalendar {
  readonly kind: "url" | "file";
  readonly content: string;
}

/** Stored calendars at most: the ones in the list and some that were added but never saved. */
export const STORE_MAX_FILES = 32;
/** How old a stored calendar that is in no list must be before it is deleted (a form may still be adding it). */
export const ORPHAN_AGE_MS = 3_600_000;

/** The name of a file of the store and of the temporary ones a crash can leave behind; the id is its first group. */
export const CALENDAR_FILE_NAME = /^calendar-([0-9a-f]{32})\.bin(?:\.tmp)?$/;
/** The stored text: its kind, a colon and the content. */
const STORED_PATTERN = /^(?:url:https?:\/\/|file:)/;

/** The encrypted files of the calendars. */
export class CalendarStore {
  private readonly env: Pick<SourceEnvironment, "dataDir" | "safeStorage">;
  private readonly log: { warn(message: string): void };
  /** Why a calendar could not be used, by its id: it is read again and again, and logged once per change. */
  private readonly unreadable = new Map<string, string>();

  /**
   * @param env the encryption and the data folder of the platform
   * @param log told when a stored calendar cannot be read or deleted (a code, never a path or an id)
   */
  constructor(env: Pick<SourceEnvironment, "dataDir" | "safeStorage">, log: { warn(message: string): void }) {
    this.env = env;
    this.log = log;
  }

  /**
   * Store a calendar under a new id.
   * @param calendar its address or its text
   * @returns the id, null when the store is full
   * @throws Error when there is no encryption or the file cannot be written
   */
  async add(calendar: StoredCalendar): Promise<string | null> {
    if ((await this.files()).length >= STORE_MAX_FILES) return null;
    const id = crypto.randomBytes(16).toString("hex");
    await this.open(id).save(`${calendar.kind}:${calendar.content}`);
    return id;
  }

  /**
   * Read a calendar.
   * @param id its id
   * @returns the address or the text, null when there is none or it cannot be decrypted
   */
  async load(id: string): Promise<StoredCalendar | null> {
    let reason: string | undefined;
    const stored = await this.open(id, (why) => (reason = why)).load();
    if (reason === undefined) {
      this.unreadable.delete(id);
    } else if (this.unreadable.get(id) !== reason) {
      this.unreadable.set(id, reason);
      this.log.warn(`Calendar: a stored calendar cannot be used (${reason}).`);
    }
    if (stored === null) return null;
    const colon = stored.indexOf(":");
    return { kind: stored.startsWith("url:") ? "url" : "file", content: stored.slice(colon + 1) };
  }

  /**
   * Delete a calendar.
   * @param id its id
   * @returns resolves once its file is gone
   */
  remove(id: string): Promise<void> {
    return this.open(id).clear();
  }

  /**
   * Delete unused calendars when the store is full. Not before that: the check reads every file.
   * @param listed the ids of the list
   * @param now the current time in milliseconds
   */
  async makeRoom(listed: readonly string[], now: number): Promise<void> {
    if ((await this.files()).length >= STORE_MAX_FILES) await this.prune(listed, now);
  }

  /**
   * Delete what belongs to no calendar of the list any more (the settings were reset, a form was closed too early).
   * @param listed the ids of the list
   * @param now the current time in milliseconds
   */
  async prune(listed: readonly string[], now: number): Promise<void> {
    const kept = new Set(listed);
    try {
      for (const { name, id } of await this.files()) {
        if (kept.has(id) && !name.endsWith(".tmp")) continue;
        const file = path.join(this.env.dataDir, name);
        if (now - (await fs.stat(file)).mtimeMs >= ORPHAN_AGE_MS) await fs.rm(file, { force: true });
      }
    } catch (error) {
      this.log.warn(`Calendar: an unused stored calendar could not be deleted (${errorCode(error)}).`);
    }
  }

  private async files(): Promise<{ readonly name: string; readonly id: string }[]> {
    return (await fs.readdir(this.env.dataDir)).flatMap((name) => {
      const id = CALENDAR_FILE_NAME.exec(name)?.[1];
      return id === undefined ? [] : [{ name, id }];
    });
  }

  private open(id: string, onUnreadable?: UnreadableSecret): KeyStore {
    return new KeyStore(
      path.join(this.env.dataDir, `calendar-${id}.bin`),
      this.env.safeStorage,
      fs,
      STORED_PATTERN,
      "calendar.secretLabel",
      onUnreadable,
    );
  }
}
