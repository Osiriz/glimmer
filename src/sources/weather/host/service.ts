/**
 * Polls the Open-Meteo forecast while the Weather content mode is active and
 * publishes a new card whenever it changed.
 *
 * Resource budget (the app runs permanently):
 *  - Nothing runs while the mode is inactive (stop() cancels the timer and the
 *    in-flight request).
 *  - ONE small request per cycle, every 30 minutes (the forecast model updates
 *    hourly; the free API asks for modest use). A 429 backs off for minutes.
 *  - Unchanged cards are not published, so the display is not touched. The card holds
 *    rounded values (whole degrees) so it rarely changes.
 *  - The last good response survives stop()/start() for the same place (the Content Source
 *    Switcher leaves and re-enters the mode every few minutes): a restart inside the poll
 *    interval shows it at once and sends no request.
 *  - A failed refresh keeps showing the last forecast; after a few failures in a row it
 *    is marked outdated. Only a failure before the first success replaces the card by
 *    a message.
 *
 * Logs contain error kinds and HTTP statuses only — never coordinates or place names.
 */

import { buildForecastCard } from "../model";
import { messageCard } from "../../../sourcekit/messageCard";
import type { OpenMeteoResponse, WeatherCard, WeatherLocation } from "../model";
import { WEATHER_POLL_INTERVAL_MS } from "../intervals";
import { WeatherApi } from "./api";
import type { FetchLike } from "../../../core/http";
import { CardOutput } from "../../../sourcekit/host/polling/cardOutput";
import { backoffDelay, PollLoop } from "../../../sourcekit/host/polling/pollLoop";
import type { PollState } from "../../../sourcekit/host/polling/pollLoop";

/** Interval between two successful refreshes. */
export const POLL_INTERVAL_MS = WEATHER_POLL_INTERVAL_MS;
/** First retry delay after a failure; doubles with every further failure of the same kind. */
export const RETRY_BASE_MS = 60_000;
/** Upper bound of the retry delay. */
export const RETRY_MAX_MS = 900_000;
/** First retry delay after HTTP 429. */
export const RATE_LIMIT_BASE_MS = 300_000;
/** Upper bound of the retry delay after HTTP 429. */
export const RATE_LIMIT_MAX_MS = 1_800_000;
/** Consecutive failures before an existing card is marked outdated. */
export const STALE_AFTER_FAILURES = 2;
/** Delay of the refresh after the system resumed from sleep. */
export const RESUME_DELAY_MS = 5000;

/** What the service needs from its environment. */
export interface WeatherServiceDeps {
  readonly fetchFn: FetchLike;
  /** Called with every card that differs from the previous one. */
  readonly onCard: (card: WeatherCard) => void;
  readonly log: { info(message: string): void; warn(message: string): void };
  /** Clock (injectable for tests). */
  readonly now?: () => number;
}

/** What survives stop()/start() for the same place: the last good response and the polling state around it. */
interface Memo {
  readonly place: string;
  readonly last: OpenMeteoResponse;
  readonly poll: PollState;
}

interface Run {
  readonly location: WeatherLocation;
  readonly abort: AbortController;
  readonly loop: PollLoop;
  readonly output: CardOutput<WeatherCard>;
  /** The last successful response (kept to show it as outdated on failures). */
  last: OpenMeteoResponse | null;
}

/** The polling service (one run at a time). */
export class WeatherService {
  private readonly deps: WeatherServiceDeps;
  private readonly now: () => number;
  private run: Run | null = null;
  private memo: Memo | null = null;

  /**
   * @param deps the environment (network, card sink, logger)
   */
  constructor(deps: WeatherServiceDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
  }

  /**
   * Start (or restart) polling; the first card arrives asynchronously through onCard (at once when the
   * response for this place is still inside the poll interval).
   * @param location the validated place (its name is the card label)
   */
  start(location: WeatherLocation): void {
    this.stop();
    const memo = this.memo?.place === JSON.stringify(location) ? this.memo : null;
    const fresh = memo !== null && memo.poll.nextPollAt > this.now();
    const run: Run = {
      location,
      abort: new AbortController(),
      loop: new PollLoop({ cycle: () => this.cycle(run), now: this.now, internalErrors: "name" }),
      output: new CardOutput(this.deps.onCard),
      // Even an expired response is kept, so a failing first request degrades to "outdated" instead of an error card.
      last: memo?.last ?? null,
    };
    this.run = run;
    if (fresh) {
      run.output.publish(
        buildForecastCard(memo.last, memo.poll.failures >= STALE_AFTER_FAILURES, location.name),
      );
      run.loop.resume(memo.poll);
    } else {
      run.loop.schedule(0);
    }
  }

  /** Stop polling and cancel the in-flight request (the last good response is remembered). */
  stop(): void {
    const run = this.run;
    if (!run) return;
    this.run = null;
    run.loop.stop();
    run.abort.abort();
    this.memo = run.last
      ? {
          place: JSON.stringify(run.location),
          last: run.last,
          poll: run.loop.snapshot(),
        }
      : null;
  }

  /** Refresh shortly (after the system resumed from sleep), without cutting a running backoff short. */
  refreshSoon(): void {
    this.run?.loop.refreshSoon(RESUME_DELAY_MS);
  }

  private async cycle(run: Run): Promise<void> {
    try {
      const response = await new WeatherApi(this.deps.fetchFn, run.location, run.abort.signal).forecast();
      if (this.run !== run) return;
      run.last = response;
      run.loop.succeeded();
      run.output.publish(buildForecastCard(response, false, run.location.name));
      run.loop.schedule(POLL_INTERVAL_MS);
    } catch (error) {
      if (this.run !== run) return;
      this.handleFailure(run, error);
    }
  }

  private handleFailure(run: Run, error: unknown): void {
    const { kind, report } = run.loop.noteFailure(error);
    if (report !== null) this.deps.log.warn(`Weather: request failed (${report}).`);

    run.loop.countFailure();
    if (run.last === null) {
      run.output.publish(failureMessage(kind));
    } else if (run.output.empty || run.loop.failures >= STALE_AFTER_FAILURES) {
      // Nothing shown yet in this run (a restart with an expired response): the outdated forecast
      // beats a blank card while the retry is pending.
      run.output.publish(buildForecastCard(run.last, true, run.location.name));
    }
    const delay =
      kind === "rate"
        ? backoffDelay(RATE_LIMIT_BASE_MS, RATE_LIMIT_MAX_MS, run.loop.kindFailures)
        : backoffDelay(RETRY_BASE_MS, RETRY_MAX_MS, run.loop.kindFailures);
    run.loop.backOff(delay);
  }
}

/**
 * The message card for a failure before any forecast arrived.
 * @param kind the failure category
 * @returns the message card
 */
function failureMessage(kind: string): WeatherCard {
  switch (kind) {
    case "network":
      return messageCard("offline", "No connection", "Check the network. Retrying automatically.");
    case "rate":
      return messageCard(
        "rate-limited",
        "Too many requests",
        "The weather service is throttling the query. Retrying in a few minutes.",
      );
    case "shape":
    case "request":
    case "internal":
      return messageCard("internal", "Weather unavailable", "Unexpected answer. Retrying automatically.");
    default:
      return messageCard("unresponsive", "Weather service is not responding", "Retrying automatically.");
  }
}
