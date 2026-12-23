/**
 * Polls the OpenRouter management API while the OpenRouter content mode is active and publishes a
 * new card whenever it changed.
 *
 * Resource budget (the app runs permanently):
 *  - Nothing runs while the mode is inactive (stop() cancels the timer and the in-flight requests).
 *  - Three small requests per cycle (two analytics queries and the balance), every 5 minutes. OpenRouter
 *    documents no limit for them, but the totals are aggregates that move slowly, so a faster poll
 *    would only cost requests.
 *  - Unchanged cards are not published, so the display is not touched.
 *  - The last good response survives stop()/start() (the Content Source Switcher leaves and re-enters
 *    the mode every few minutes, D25): a restart inside the poll interval shows it at once and sends
 *    nothing, and the minimum request gap holds across restarts. forget() drops it (the key changed).
 *  - A failed refresh keeps showing the last numbers, marked as outdated; only a missing or refused
 *    key or a failure before the first success replaces the card by a message.
 *  - A refused key (401) or a key that is not a management key (403) stops the polling: the user has
 *    to fix it, start() runs again after saving.
 *
 * Logs contain error kinds, HTTP statuses and cause codes only — never keys, amounts or model names.
 */

import { buildUsageCard } from "../model";
import { messageCard } from "../../../sourcekit/messageCard";
import type { OpenrouterCard, UsageData } from "../model";
import { OPENROUTER_POLL_INTERVAL_MS } from "../intervals";
import { timeSince } from "../../../shared/content/wallClock";
import { OpenrouterApi } from "./api";
import type { FetchLike } from "../../../core/http";
import { CardOutput } from "../../../sourcekit/host/polling/cardOutput";
import { backoffDelay, PollLoop } from "../../../sourcekit/host/polling/pollLoop";
import type { PollState } from "../../../sourcekit/host/polling/pollLoop";
import { OutageLog } from "../../../sourcekit/host/polling/outageLog";
import type { SourceLog } from "../../../sourcekit/host/polling/outageLog";
import { SectionLog } from "../../../sourcekit/host/polling/sectionLog";

/** Interval between two successful refreshes. */
export const POLL_INTERVAL_MS = OPENROUTER_POLL_INTERVAL_MS;
/** First retry delay after a failure; doubles with every further failure of the same kind. */
export const RETRY_BASE_MS = 30_000;
/** Upper bound of the retry delay. */
export const RETRY_MAX_MS = 600_000;
/** First retry delay after HTTP 429. */
export const RATE_LIMIT_BASE_MS = 300_000;
/** Upper bound of the delay after HTTP 429. */
export const RATE_LIMIT_MAX_MS = 1_800_000;
/** Consecutive failures before an existing card is marked outdated. */
export const STALE_AFTER_FAILURES = 2;
/** Delay of the refresh after the system resumed from sleep. */
export const RESUME_DELAY_MS = 5000;
/** Never start two requests closer together than this (a resume or a switcher round must not hammer). */
export const MIN_REQUEST_GAP_MS = 60_000;

/** What the service needs from its environment. */
export interface OpenrouterServiceDeps {
  /** Reads the stored key (null when none). */
  readonly loadKey: () => Promise<string | null>;
  readonly fetchFn: FetchLike;
  /** Called with every card that differs from the previous one. */
  readonly onCard: (card: OpenrouterCard) => void;
  readonly log: SourceLog;
  /** Clock (injectable for tests). */
  readonly now?: () => number;
}

/** What survives stop()/start(): the last good response and the polling state around it. */
interface Memo {
  readonly last: UsageData;
  readonly poll: PollState;
  readonly lastRequestAt: number;
}

interface Run {
  /** The monthly budget of this run (shown on the card, not part of the remembered response). */
  readonly budget: number | null;
  readonly abort: AbortController;
  readonly loop: PollLoop;
  readonly output: CardOutput<OpenrouterCard>;
  /** The last successful response (kept to show it as outdated on failures). */
  last: UsageData | null;
  lastRequestAt: number;
}

/** The polling service (one run at a time). */
export class OpenrouterService {
  private readonly deps: OpenrouterServiceDeps;
  private readonly now: () => number;
  private readonly outage: OutageLog;
  private readonly sections: SectionLog;
  private run: Run | null = null;
  private memo: Memo | null = null;

  /**
   * @param deps the environment (key, network, card sink, logger)
   */
  constructor(deps: OpenrouterServiceDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
    this.outage = new OutageLog(deps.log, "OpenRouter", this.now);
    this.sections = new SectionLog(deps.log, "OpenRouter");
  }

  /**
   * Start (or restart) polling; the first card arrives asynchronously through onCard (at once when the
   * last response is still inside the poll interval).
   * @param budget the monthly budget in US dollars, null for none
   */
  start(budget: number | null): void {
    this.stop();
    const now = this.now();
    const memo = this.memo;
    const fresh = memo !== null && memo.poll.nextPollAt > this.now();
    const run: Run = {
      budget,
      abort: new AbortController(),
      loop: new PollLoop({ cycle: () => this.cycle(run), now: this.now, internalErrors: "message" }),
      output: new CardOutput(this.deps.onCard),
      // Even an expired response is kept, so a failing first request degrades to "outdated" instead of an error card.
      last: memo?.last ?? null,
      lastRequestAt: memo?.lastRequestAt ?? Number.NEGATIVE_INFINITY,
    };
    this.run = run;
    if (fresh) {
      run.output.publish(buildUsageCard(memo.last, budget, memo.poll.failures >= STALE_AFTER_FAILURES));
      run.loop.resume(memo.poll);
    } else {
      run.loop.schedule(Math.max(0, MIN_REQUEST_GAP_MS - timeSince(run.lastRequestAt, now)));
    }
  }

  /** Stop polling and cancel the in-flight requests (the last good response is remembered). */
  stop(): void {
    const run = this.run;
    if (!run) return;
    this.run = null;
    run.loop.stop();
    run.abort.abort();
    this.memo = run.last
      ? {
          last: run.last,
          poll: run.loop.snapshot(),
          lastRequestAt: run.lastRequestAt,
        }
      : null;
  }

  /** Drop the remembered response and what the log said about it (the key changed or was removed). */
  forget(): void {
    this.outage.reset();
    this.sections.reset();
    this.memo = null;
    // A running poll would hand its last response back to the memo on stop(): drop it there as well.
    if (this.run) this.run.last = null;
  }

  /**
   * Refresh shortly (after the system resumed from sleep), respecting the minimum request gap
   * and any running failure backoff (a rate-limit backoff must not be cut short by a resume).
   */
  refreshSoon(): void {
    const run = this.run;
    if (!run) return;
    run.loop.refreshSoon(
      Math.max(RESUME_DELAY_MS, MIN_REQUEST_GAP_MS - timeSince(run.lastRequestAt, this.now())),
    );
  }

  private async cycle(run: Run): Promise<void> {
    try {
      const key = await this.deps.loadKey();
      if (this.run !== run) return;
      if (!key) {
        run.output.publish(
          messageCard(
            "no-credential",
            "No key",
            "Please enter the OpenRouter management key under Content → OpenRouter.",
          ),
        );
        return;
      }
      run.lastRequestAt = this.now();
      const api = new OpenrouterApi(this.deps.fetchFn, key, run.abort.signal);
      const data = await api.usage(run.lastRequestAt);
      if (this.run !== run) return;
      // Built first: only an answer that makes a card is a success and may be shown again later.
      const card = buildUsageCard(data, run.budget, false);
      run.last = data;
      run.loop.succeeded();
      this.outage.answered();
      this.sections.report(api.missing);
      run.output.publish(card);
      run.loop.schedule(POLL_INTERVAL_MS);
    } catch (error) {
      if (this.run !== run) return;
      this.handleFailure(run, error);
    }
  }

  private handleFailure(run: Run, error: unknown): void {
    const { kind, report } = run.loop.noteFailure(error);
    if (kind === "auth" || kind === "scope") {
      this.outage.failed(kind, report, "stopped until another key is saved or the card is loaded again");
      // Retrying with the same key is pointless; the user has to fix it (saving restarts the service).
      run.output.publish(
        kind === "auth"
          ? messageCard(
              "unauthorized",
              "Key rejected",
              "OpenRouter refused the key. Check it, then save it again.",
            )
          : messageCard(
              "forbidden",
              "Management key needed",
              "Usage statistics need a management key; a normal API key is not enough. Create one under Settings → Management Keys on openrouter.ai.",
            ),
      );
      this.stop();
      // What a refused key showed earlier must not come back with another key.
      this.memo = null;
      return;
    }

    this.outage.failed(kind, report);
    run.loop.countFailure();
    // Planned before the card: nothing that goes wrong with it can end the retries.
    run.loop.backOff(
      kind === "rate"
        ? backoffDelay(RATE_LIMIT_BASE_MS, RATE_LIMIT_MAX_MS, run.loop.kindFailures)
        : backoffDelay(RETRY_BASE_MS, RETRY_MAX_MS, run.loop.kindFailures),
    );
    if (run.last === null) {
      run.output.publish(failureMessage(kind));
    } else if (run.output.empty || run.loop.failures >= STALE_AFTER_FAILURES) {
      // Nothing shown yet in this run (a restart with an expired response): the outdated numbers
      // beat a blank card while the retry is pending.
      run.output.publish(buildUsageCard(run.last, run.budget, true));
    }
  }
}

/**
 * The message card for a failure before any data arrived.
 * @param kind the failure category (not auth/scope)
 * @returns the message card
 */
function failureMessage(kind: string): OpenrouterCard {
  switch (kind) {
    case "network":
      return messageCard("offline", "No connection to OpenRouter", "Retrying automatically.");
    case "rate":
      return messageCard(
        "rate-limited",
        "Too many requests",
        "OpenRouter is throttling the query. Retrying in a few minutes.",
      );
    case "shape":
    case "internal":
      return messageCard("internal", "OpenRouter unavailable", "Unexpected answer. Retrying automatically.");
    default:
      return messageCard("unresponsive", "OpenRouter is not responding", "Retrying automatically.");
  }
}
