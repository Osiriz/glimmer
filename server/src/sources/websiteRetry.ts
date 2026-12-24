/**
 * Tries a webpage again that could not be loaded, like the Windows app does (`shared/content/websiteRetry.ts`): when the
 * container starts together with its host, the network is often not up yet. Something else is on the display meanwhile.
 */

import { websiteRetryDelayMs } from "../../../src/shared/content/websiteRetry";
import { describeDuration } from "../../../src/shared/diagnostics/duration";
import { errorMessage } from "../../../src/shared/diagnostics/errorMessage";

/** What the retry needs. */
export interface WebsiteRetryOptions {
  /** Put the webpage on the display; rejects when it cannot be loaded. */
  readonly load: () => Promise<void>;
  /** Whether the webpage is still wanted and not on the display: otherwise the retry ends. */
  readonly wanted: () => boolean;
  /** Called when the webpage is on the display after all. */
  readonly onLoaded: () => void;
  /** The time now in milliseconds since 1970, for the length of the outage. */
  readonly wallClock: () => number;
  readonly log: Record<"notice" | "warn", (message: string) => void>;
}

/** One webpage that failed. */
interface Failure {
  readonly since: number;
  count: number;
  /** What the log said last: the same cause is not logged with every try. */
  reason: string;
}

/** The retry of the webpage. */
export class WebsiteRetry {
  private readonly options: WebsiteRetryOptions;
  private failure: Failure | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** @param options how the page is loaded and whom to tell */
  constructor(options: WebsiteRetryOptions) {
    this.options = options;
  }

  /** @returns whether another try will follow */
  get active(): boolean {
    return this.failure !== null && this.options.wanted();
  }

  /**
   * The webpage could not be loaded: try it again until it loads or {@link cancel} is called.
   * @param error why (the caller has logged it)
   */
  begin(error: unknown): void {
    this.cancel();
    this.failure = { since: this.options.wallClock(), count: 1, reason: errorMessage(error) };
    this.arm(this.failure);
  }

  /** Do not try again. */
  cancel(): void {
    clearTimeout(this.timer);
    this.failure = null;
  }

  /**
   * Plan the next try.
   * @param failure the failure it belongs to
   */
  private arm(failure: Failure): void {
    this.timer = setTimeout(() => void this.attempt(failure), websiteRetryDelayMs(failure.count));
  }

  /**
   * Try once.
   * @param failure the failure it belongs to
   */
  private async attempt(failure: Failure): Promise<void> {
    const { load, wanted, onLoaded, wallClock, log } = this.options;
    if (!wanted()) {
      this.cancel();
      return;
    }
    try {
      await load();
    } catch (error) {
      // Called off, or begun anew, while the page was loading.
      if (this.failure !== failure) return;
      failure.count++;
      const reason = errorMessage(error);
      if (reason !== failure.reason) log.warn(`The website could still not be started (${reason}).`);
      failure.reason = reason;
      this.arm(failure);
      return;
    }
    if (this.failure !== failure) return;
    this.failure = null;
    const duration = describeDuration(wallClock() - failure.since);
    log.notice(`The website loads again (failed attempts: ${failure.count}, first one ${duration} ago).`);
    onLoaded();
  }
}
