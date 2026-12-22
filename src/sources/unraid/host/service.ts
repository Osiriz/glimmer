/**
 * Polls the Unraid GraphQL API while the Unraid content mode is active and
 * publishes a new card whenever it changed.
 *
 * Resource budget (the app runs permanently):
 *  - Nothing runs while the mode is inactive (stop() cancels the timer and the
 *    in-flight request).
 *  - ONE small request per cycle, every 10 seconds (the server is the user's own, on the LAN).
 *  - Unchanged cards are not published, so the display is not touched. The card holds rounded
 *    values (whole percent/°C) so it rarely changes.
 *  - A failed refresh keeps showing the last numbers; after a few failures in a row they are marked
 *    outdated. Only a missing key, a rejected key or a failure before the first success replaces
 *    the card by a message.
 *  - A rejected key stops the polling: the user has to fix it, start() runs again after saving.
 *
 * Logs contain error kinds and HTTP statuses only — never keys, URLs or values.
 */

import { buildStatusCard } from "../model";
import { messageCard } from "../../../sourcekit/messageCard";
import type { UnraidCard, UnraidResponse } from "../model";
import { UNRAID_POLL_INTERVAL_MS } from "../intervals";
import { UnraidApi } from "./api";
import type { FetchLike } from "../../../core/http";
import { CardOutput } from "../../../sourcekit/host/polling/cardOutput";
import { backoffDelay, PollLoop } from "../../../sourcekit/host/polling/pollLoop";

/** Interval between two successful refreshes. */
export const POLL_INTERVAL_MS = UNRAID_POLL_INTERVAL_MS;
/** First retry delay after a failure; doubles with every further failure of the same kind. */
export const RETRY_BASE_MS = 10_000;
/** Upper bound of the retry delay. */
export const RETRY_MAX_MS = 120_000;
/** Consecutive failures before an existing card is marked outdated. */
export const STALE_AFTER_FAILURES = 3;
/** Delay of the refresh after the system resumed from sleep. */
export const RESUME_DELAY_MS = 5000;

/** What the service needs from its environment. */
export interface UnraidServiceDeps {
  /** Reads the stored API key (null when none). */
  readonly loadKey: () => Promise<string | null>;
  readonly fetchFn: FetchLike;
  /** Called with every card that differs from the previous one. */
  readonly onCard: (card: UnraidCard) => void;
  readonly log: { info(message: string): void; warn(message: string): void };
  /** Clock (injectable for tests). */
  readonly now?: () => number;
}

interface Run {
  readonly origin: string;
  readonly abort: AbortController;
  readonly loop: PollLoop;
  readonly output: CardOutput<UnraidCard>;
  /** The last successful response (kept to show it as outdated on failures). */
  last: UnraidResponse | null;
}

/** The polling service (one run at a time). */
export class UnraidService {
  private readonly deps: UnraidServiceDeps;
  private readonly now: () => number;
  private run: Run | null = null;

  /**
   * @param deps the environment (key, network, card sink, logger)
   */
  constructor(deps: UnraidServiceDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
  }

  /**
   * Start (or restart) polling; the first card arrives asynchronously through onCard.
   * @param origin the normalized server origin (`http://host[:port]`)
   */
  start(origin: string): void {
    this.stop();
    const run: Run = {
      origin,
      abort: new AbortController(),
      loop: new PollLoop({ cycle: () => this.cycle(run), now: this.now, internalErrors: "message" }),
      output: new CardOutput(this.deps.onCard),
      last: null,
    };
    this.run = run;
    run.loop.schedule(0);
  }

  /** Stop polling and cancel the in-flight request. */
  stop(): void {
    const run = this.run;
    if (!run) return;
    this.run = null;
    run.loop.stop();
    run.abort.abort();
  }

  /** Refresh shortly (after the system resumed from sleep), without cutting a running backoff short. */
  refreshSoon(): void {
    this.run?.loop.refreshSoon(RESUME_DELAY_MS);
  }

  private async cycle(run: Run): Promise<void> {
    try {
      const key = await this.deps.loadKey();
      if (this.run !== run) return;
      if (!key) {
        run.output.publish(
          messageCard(
            "no-credential",
            "No API key",
            "Please enter the Unraid API key under Content → Unraid.",
          ),
        );
        return;
      }
      const data = await new UnraidApi(this.deps.fetchFn, run.origin, key, run.abort.signal).status();
      if (this.run !== run) return;
      run.last = data;
      run.loop.succeeded();
      run.output.publish(buildStatusCard(data, false, this.now()));
      run.loop.schedule(POLL_INTERVAL_MS);
    } catch (error) {
      if (this.run !== run) return;
      this.handleFailure(run, error);
    }
  }

  private handleFailure(run: Run, error: unknown): void {
    const { kind, report } = run.loop.noteFailure(error);
    if (report !== null) this.deps.log.warn(`Unraid: request failed (${report}).`);

    if (kind === "auth") {
      // Retrying with the same key is pointless; the user has to fix it (saving restarts the service).
      run.output.publish(
        messageCard(
          "unauthorized",
          "API key rejected",
          "Unraid refused the key. Check the key and its role, then save it again.",
        ),
      );
      this.stop();
      return;
    }

    run.loop.countFailure();
    if (run.last === null) {
      run.output.publish(failureMessage(kind));
    } else if (run.loop.failures >= STALE_AFTER_FAILURES) {
      run.output.publish(buildStatusCard(run.last, true, this.now()));
    }
    const delay = backoffDelay(RETRY_BASE_MS, RETRY_MAX_MS, run.loop.kindFailures);
    run.loop.backOff(delay);
  }
}

/**
 * The message card for a failure before any data arrived.
 * @param kind the failure category (not auth)
 * @returns the message card
 */
function failureMessage(kind: string): UnraidCard {
  switch (kind) {
    case "network":
      return messageCard(
        "offline",
        "Unraid unreachable",
        "Check the address and the network. Retrying automatically.",
      );
    case "shape":
    case "internal":
      return messageCard("internal", "Unraid unavailable", "Unexpected answer. Retrying automatically.");
    default:
      return messageCard("unresponsive", "Unraid is not responding", "Retrying automatically.");
  }
}
