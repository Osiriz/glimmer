/**
 * When a polling service asks next: the timer, the count of failures and the backoff after them. The services
 * (`<name>/service.ts`) decide what to ask, what a failure shows and how long the waits are; what is the same in all of
 * them is here. A service makes one loop per run (RSS: one per feed) and stops it with the run.
 */

import { timeLeft } from "../../../shared/content/wallClock";
import { redactPaths } from "../../../core/security";
import { describeFailure, SourceApiError } from "./sourceApiError";

/** What a service remembers of a loop over stop() and start(). */
export interface PollState {
  /** Consecutive failures of any kind (decides when a card is marked outdated). */
  readonly failures: number;
  /** Consecutive failures of the current kind only (drives the backoff). */
  readonly kindFailures: number;
  /** The kind of the last failure, null after a success. */
  readonly lastErrorKind: string | null;
  /** Earliest time the next request may start (a resume must not shorten a backoff). */
  readonly nextAllowedAt: number;
  /** The backoff that set nextAllowedAt (a clock set back must not make the wait longer). */
  readonly backoffMs: number;
  /** When the next request is planned (an answer is fresh until then). */
  readonly nextPollAt: number;
  /** The delay that set nextPollAt. */
  readonly pollDelayMs: number;
}

/** Wait after a cycle that threw instead of handling its error (a bug): the source goes on, but slowly. */
export const BROKEN_CYCLE_RETRY_MS = 300_000;

/** How a loop is set up. */
export interface PollLoopOptions {
  /** One request with everything that follows from it; it schedules the next one and handles its own errors. */
  readonly cycle: () => Promise<void>;
  /** The wall clock. */
  readonly now: () => number;
  /**
   * What the log may say about an error that is no answer of the API (a bug, the key store): its message with the
   * paths masked, or only its name for a source whose requests carry a secret or personal data in the address.
   */
  readonly internalErrors: "message" | "name";
}

/** A failure as the service sees it. */
export interface NotedFailure {
  /** The kind of the API error, "internal" for anything else. */
  readonly kind: string;
  /** The text for the log; {@link OutageLog} writes it once per outage and kind. */
  readonly report: string;
}

/**
 * A wait that doubles with every failure.
 * @param baseMs the wait after the first failure
 * @param maxMs the longest wait
 * @param failures how many failures there were in a row (from 1)
 * @returns the wait in milliseconds
 */
export function backoffDelay(baseMs: number, maxMs: number, failures: number): number {
  return Math.min(baseMs * 2 ** (failures - 1), maxMs);
}

/** The timer and the failures of one run. */
export class PollLoop {
  private readonly options: PollLoopOptions;
  private state: PollState;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private stopped = false;

  /** @param options the request, the clock and what the log may say */
  constructor(options: PollLoopOptions) {
    this.options = options;
    this.state = {
      failures: 0,
      kindFailures: 0,
      lastErrorKind: null,
      nextAllowedAt: Number.NEGATIVE_INFINITY,
      backoffMs: 0,
      nextPollAt: options.now(),
      pollDelayMs: 0,
    };
  }

  /** @returns the consecutive failures of any kind */
  get failures(): number {
    return this.state.failures;
  }

  /** @returns the consecutive failures of the current kind */
  get kindFailures(): number {
    return this.state.kindFailures;
  }

  /** @returns the kind of the last failure, null after a success */
  get lastErrorKind(): string | null {
    return this.state.lastErrorKind;
  }

  /** @returns the state to remember over a stop */
  snapshot(): PollState {
    return this.state;
  }

  /**
   * Go on where an earlier run stopped: its failures count on and its next request keeps its time.
   * @param state the remembered state
   */
  resume(state: PollState): void {
    this.state = state;
    // The time of an overdue request is over: it is asked at once.
    this.schedule(Math.max(0, timeLeft(state.nextPollAt, state.pollDelayMs, this.options.now())));
  }

  /**
   * Plan the next request; it replaces the one that was planned.
   * @param delayMs the wait until then
   */
  schedule(delayMs: number): void {
    this.clearTimer();
    this.stopped = false;
    this.state = { ...this.state, nextPollAt: this.options.now() + delayMs, pollDelayMs: delayMs };
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.run();
    }, delayMs);
  }

  /** Forget the planned request (the run ended). */
  stop(): void {
    this.stopped = true;
    this.clearTimer();
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /**
   * Ask again shortly (the system resumed from sleep), without cutting a running backoff short. Nothing happens while
   * a request is under way.
   * @param delayMs the shortest wait
   * @returns whether a request was planned
   */
  refreshSoon(delayMs: number): boolean {
    if (this.running) return false;
    const { nextAllowedAt, backoffMs } = this.state;
    this.schedule(Math.max(delayMs, timeLeft(nextAllowedAt, backoffMs, this.options.now())));
    return true;
  }

  /** The request was answered: the failures are over. */
  succeeded(): void {
    this.state = {
      ...this.state,
      failures: 0,
      kindFailures: 0,
      lastErrorKind: null,
      nextAllowedAt: Number.NEGATIVE_INFINITY,
    };
  }

  /**
   * Take note of the kind of a failure. It does not count yet ({@link countFailure}): a refused key ends the run.
   * @param error whatever was thrown
   * @returns its kind and what to log
   */
  noteFailure(error: unknown): NotedFailure {
    const known = error instanceof SourceApiError;
    const kind = known ? error.kind : "internal";
    if (this.state.lastErrorKind !== kind) {
      this.state = { ...this.state, lastErrorKind: kind, kindFailures: 0 };
    }
    if (!known) return { kind, report: `${kind}: ${this.describe(error)}` };
    return { kind, report: describeFailure(kind, error.status, error.causeCode) };
  }

  /** Count the failure that was noted last. */
  countFailure(): void {
    this.state = {
      ...this.state,
      failures: this.state.failures + 1,
      kindFailures: this.state.kindFailures + 1,
    };
  }

  /**
   * Wait after a failure; a resume does not cut this wait short.
   * @param delayMs the wait
   */
  backOff(delayMs: number): void {
    this.state = { ...this.state, nextAllowedAt: this.options.now() + delayMs, backoffMs: delayMs };
    this.schedule(delayMs);
  }

  private async run(): Promise<void> {
    this.running = true;
    try {
      await this.options.cycle();
    } catch (error) {
      // The cycle handles its own errors, so this is a bug in the handling. Without a new plan the source would be
      // silent until the next start. The error goes on to the log of unhandled rejections.
      if (!this.stopped && this.timer === null) this.backOff(BROKEN_CYCLE_RETRY_MS);
      throw error;
    } finally {
      this.running = false;
    }
  }

  private describe(error: unknown): string {
    if (!(error instanceof Error)) return typeof error;
    if (this.options.internalErrors === "name") return error.name;
    return `${error.name}: ${redactPaths(error.message)}`.slice(0, 200);
  }
}
