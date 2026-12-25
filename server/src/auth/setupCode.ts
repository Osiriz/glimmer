/**
 * The code that proves, while there is no PIN yet, that somebody stands in front of the display: the display shows it
 * and the page asks for it. Whoever enters it gets a ticket, and only the ticket allows to set the PIN. A code is made
 * when a page asks for one, is the same for all pages, counts once and for ten minutes, and is replaced after too many
 * wrong entries.
 */

import { AttemptLock } from "./attemptLock";
import { CODE_DIGITS } from "./pinRules";

/** How long a code and a ticket are valid. */
export const CODE_VALID_MS = 10 * 60_000;

/** What the setup code needs. */
export interface SetupCodeOptions {
  /** A monotonic clock in milliseconds. */
  readonly now: () => number;
  readonly randomBytes: (size: number) => Buffer;
  /** Shows a code to whoever stands in front of the display, or takes it away (null). */
  readonly announce: (code: string | null) => void;
  /** Called when too many wrong codes were entered, with the wait in milliseconds. */
  readonly onLocked: (waitMs: number) => void;
}

/** What became of an entered code. */
export type CodeResult =
  | { readonly kind: "ticket"; readonly ticket: string }
  /** Nothing is compared for so long. */
  | { readonly kind: "locked"; readonly retryMs: number }
  | { readonly kind: "wrong" }
  /** No code is shown any more. */
  | { readonly kind: "expired" };

/** The code on the display and the ticket for it. */
export class SetupCode {
  private readonly options: SetupCodeOptions;
  private readonly lock: AttemptLock;
  private code: { readonly text: string; readonly until: number } | null = null;
  private ticket: { readonly text: string; readonly until: number } | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** @param options the clock, the random source and the display */
  constructor(options: SetupCodeOptions) {
    this.options = options;
    this.lock = new AttemptLock(options.now);
  }

  /** @returns how long no code is accepted, in milliseconds; 0 when one is */
  get lockedMs(): number {
    return this.lock.remainingMs;
  }

  /**
   * Show a code, the current one if there is one.
   * @returns how long it is valid in milliseconds, or null during a lock
   */
  show(): number | null {
    if (this.lock.remainingMs > 0) return null;
    const now = this.options.now();
    if (this.code === null || this.code.until <= now) {
      const number = this.options.randomBytes(6).readUIntBE(0, 6) % 10 ** CODE_DIGITS;
      this.code = { text: String(number).padStart(CODE_DIGITS, "0"), until: now + CODE_VALID_MS };
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.withdraw(), CODE_VALID_MS);
      this.options.announce(this.code.text);
    }
    return this.code.until - now;
  }

  /**
   * Check a code.
   * @param entered the digits
   * @returns a ticket for the right one
   */
  enter(entered: string): CodeResult {
    const retryMs = this.lock.remainingMs;
    if (retryMs > 0) return { kind: "locked", retryMs };
    const now = this.options.now();
    if (this.code === null || this.code.until <= now) return { kind: "expired" };
    if (entered !== this.code.text) {
      const waitMs = this.lock.failed();
      if (waitMs === 0) return { kind: "wrong" };
      this.withdraw();
      this.options.onLocked(waitMs);
      return { kind: "locked", retryMs: waitMs };
    }
    this.lock.succeeded();
    this.withdraw();
    const ticket = this.options.randomBytes(32).toString("hex");
    this.ticket = { text: ticket, until: now + CODE_VALID_MS };
    return { kind: "ticket", ticket };
  }

  /**
   * Whether a ticket allows to set the PIN.
   * @param ticket the ticket of the request
   * @returns true for the newest one while it is valid
   */
  accepts(ticket: string): boolean {
    return this.ticket !== null && this.ticket.text === ticket && this.ticket.until > this.options.now();
  }

  /** End the setup: no code and no ticket counts any more. */
  end(): void {
    this.withdraw();
    this.ticket = null;
  }

  /** Take the code from the display; it does not count any more. */
  private withdraw(): void {
    clearTimeout(this.timer);
    if (this.code === null) return;
    this.code = null;
    this.options.announce(null);
  }
}
