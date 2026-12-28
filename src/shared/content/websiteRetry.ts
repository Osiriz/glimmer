/**
 * Tries a webpage again that could not be loaded, in the app and on the server: when the computer starts, the network is
 * often not up yet.
 */

import { describeDuration } from "../diagnostics/duration";

/** The first wait: at the start of Windows the network is usually up by then. */
export const WEBSITE_RETRY_BASE_MS = 15_000;

/** The longest wait between two tries. */
export const WEBSITE_RETRY_MAX_MS = 300_000;

/**
 * The wait before the next try; it doubles with every failure.
 * @param failures how often the page failed in a row (at least 1)
 * @returns the wait in milliseconds
 */
export function websiteRetryDelayMs(failures: number): number {
  return Math.min(WEBSITE_RETRY_BASE_MS * 2 ** (failures - 1), WEBSITE_RETRY_MAX_MS);
}

/** What the retry needs. */
export interface WebsiteRetryOptions {
  /** Load the webpage once more; rejects when it cannot be loaded. */
  readonly load: () => Promise<void>;
  /** Whether the webpage is still wanted and not on the display: otherwise the retry ends. */
  readonly wanted: () => boolean;
  /** Whether a try has to wait for its next turn (the user is typing another address). */
  readonly postponed?: () => boolean;
  /** Called when a try has loaded the webpage. */
  readonly onLoaded?: () => void;
  /** The text of an error; the same text is not logged with every try. */
  readonly describe: (error: unknown) => string;
  /** The time now in milliseconds since 1970, for the length of the outage. */
  readonly wallClock: () => number;
  readonly log: Record<"notice" | "warn", (message: string) => void>;
}

/** An address whose loads fail in a row. */
interface Outage {
  readonly address: string;
  readonly since: number;
  count: number;
  /** What the log said last. */
  reason: string;
}

/** The retry of the webpage. */
export class WebsiteRetry {
  private readonly options: WebsiteRetryOptions;
  private outage: Outage | null = null;
  /** The try that is planned or running; a try that is not this one any more was called off. */
  private planned: object | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** @param options how the page is loaded and whom to tell */
  constructor(options: WebsiteRetryOptions) {
    this.options = options;
  }

  /** @returns whether another try will follow */
  get active(): boolean {
    return this.planned !== null && this.options.wanted();
  }

  /**
   * The webpage could not be loaded: try it again until it loads or is called off.
   * @param address the address that failed
   * @param error why
   * @returns whether the log does not have this cause yet
   */
  begin(address: string, error: unknown): boolean {
    if (this.outage?.address !== address) {
      this.outage = { address, since: this.options.wallClock(), count: 0, reason: "" };
    }
    return this.failed(this.outage, error);
  }

  /**
   * The webpage is loaded: end the retry, and say so when it had failed before.
   * @param address the address that was loaded
   */
  loaded(address: string): void {
    const { outage } = this;
    this.forget();
    if (outage?.address !== address) return;
    const { wallClock, log } = this.options;
    const duration = describeDuration(wallClock() - outage.since);
    log.notice(`The webpage loads again (failed attempts: ${outage.count}, first one ${duration} ago).`);
  }

  /** Do not try again. The failures are remembered: a rotation that comes back to the page must not log them anew. */
  cancel(): void {
    clearTimeout(this.timer);
    this.planned = null;
  }

  /** Do not try again, and count from the beginning the next time. */
  forget(): void {
    this.cancel();
    this.outage = null;
  }

  /**
   * Count a failure and plan the next try.
   * @param outage the failures in a row
   * @param error why it failed this time
   * @returns whether the cause is another one than before
   */
  private failed(outage: Outage, error: unknown): boolean {
    outage.count++;
    const reason = this.options.describe(error);
    const isNew = reason !== outage.reason;
    outage.reason = reason;
    this.plan(outage);
    return isNew;
  }

  /**
   * Plan the next try, in place of one that is planned already.
   * @param outage the failures in a row
   */
  private plan(outage: Outage): void {
    this.cancel();
    const own = {};
    this.planned = own;
    this.timer = setTimeout(() => void this.attempt(outage, own), websiteRetryDelayMs(outage.count));
  }

  /**
   * Try once.
   * @param outage the failures in a row
   * @param own this try
   */
  private async attempt(outage: Outage, own: object): Promise<void> {
    const { load, wanted, postponed, onLoaded, log } = this.options;
    if (!wanted()) {
      this.cancel();
      return;
    }
    if (postponed?.() === true) {
      this.plan(outage);
      return;
    }
    try {
      await load();
    } catch (error) {
      if (this.planned === own && this.failed(outage, error)) {
        log.warn(`The webpage still cannot be loaded (${outage.reason}).`);
      }
      return;
    }
    if (this.planned !== own) return;
    this.loaded(outage.address);
    onLoaded?.();
  }
}
