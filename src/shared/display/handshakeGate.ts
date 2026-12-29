/**
 * Remembers which displays did not answer a handshake that may restart them, so that nothing is sent to them again until the
 * user tries again, and whether another display was in use, so that no automatic attempt goes to such a display instead of
 * it. One instance per run of the app or the server, keyed by the USB IDs of the display.
 */

import { z } from "zod";

/** The key of every display that shares its IDs with no other device. */
export const OTHER_DISPLAY = "other";

/** Keeps the memory beyond the life of the object; both may throw. */
export interface GateStore {
  load(): string | null;
  save(text: string): void;
}

const SavedSchema = z.object({
  successes: z.array(z.string()),
  blocked: z.array(z.string()),
  last: z.string().nullable(),
  lifted: z.boolean(),
});

/** The memory of the handshakes. */
export class HandshakeGate {
  private readonly successes = new Set<string>();
  private readonly blocked = new Set<string>();
  /** The display that was connected last. */
  private last: string | null = null;
  /** The user tried again: another display being the last one does not count until one is connected. */
  private lifted = false;
  private readonly store: GateStore | undefined;

  /** @param store where the memory is kept; without one it ends with the object. A broken value counts as empty. */
  constructor(store?: GateStore) {
    this.store = store;
    this.restore();
  }

  /**
   * A handshake succeeded.
   * @param key the display
   */
  succeeded(key: string): void {
    this.successes.add(key);
    this.blocked.delete(key);
    this.connected(key);
  }

  /**
   * A display is in use.
   * @param key the display
   */
  connected(key: string): void {
    this.last = key;
    this.lifted = false;
    this.persist();
  }

  /**
   * A handshake failed, or one is about to send something. Without an earlier success the display is blocked.
   * @param key the display
   */
  failed(key: string): void {
    if (!this.successes.has(key)) this.blocked.add(key);
    this.persist();
  }

  /**
   * Whether a handshake with the display has ever succeeded.
   * @param key the display
   * @returns true after a success
   */
  hasSucceeded(key: string): boolean {
    return this.successes.has(key);
  }

  /**
   * Whether nothing may be sent to the display.
   * @param key the display
   * @returns true after a failure without an earlier success, until `allowAgain()`
   */
  isBlocked(key: string): boolean {
    return this.blocked.has(key);
  }

  /**
   * Whether another display than this one was connected last.
   * @param key the display
   * @returns true when so, also after the user tried again
   */
  otherInUse(key: string): boolean {
    return this.last !== null && this.last !== key;
  }

  /**
   * Whether an attempt that the user did not start may go to the display.
   * @param key the display
   * @returns false for a blocked one, and for one without a success while another display was in use
   */
  mayAutoTry(key: string): boolean {
    if (this.blocked.has(key)) return false;
    return this.lifted || this.successes.has(key) || !this.otherInUse(key);
  }

  /** The user tries again: every display may be asked once more, also by itself. */
  allowAgain(): void {
    this.blocked.clear();
    this.lifted = true;
    this.persist();
  }

  private restore(): void {
    try {
      const saved = SavedSchema.safeParse(JSON.parse(this.store?.load() ?? "null"));
      if (!saved.success) return;
      for (const key of saved.data.successes) this.successes.add(key);
      for (const key of saved.data.blocked) this.blocked.add(key);
      this.last = saved.data.last;
      this.lifted = saved.data.lifted;
    } catch {
      // Unreadable counts as empty.
    }
  }

  private persist(): void {
    try {
      this.store?.save(
        JSON.stringify({
          successes: [...this.successes],
          blocked: [...this.blocked],
          last: this.last,
          lifted: this.lifted,
        }),
      );
    } catch {
      // Without the store the memory lasts as long as this object.
    }
  }
}
