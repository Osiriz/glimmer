/**
 * Asks the API of the user while the content mode is active and publishes a new card whenever it changed.
 *
 * Resource budget (the app runs permanently):
 *  - Nothing runs while the mode is inactive (stop() cancels the timer and the request).
 *  - One request per interval. The last answer of every card is kept over stop()/start() (D25), so the change between
 *    content sources asks no more often than the interval; so is the history of the graphs.
 *  - With a condition that goes by the time, the card is built again from the last answer in between, without a request.
 *  - Unchanged cards are not published, so the display is not touched.
 *  - A failed request keeps the last card; after a few failures in a row it is marked as outdated. An answer without
 *    any of the picked values is a failure too (`mismatch`), and then an error card takes their place.
 *  - An API that answers is not asked more often than the interval, also after a failure, and no sooner than its
 *    `Retry-After` asks.
 *  - A refused login ends the requests until {@link CustomapiService.forget} or a sample is answered
 *    ({@link CustomapiService.sampleAnswered}): some servers lock out an address that goes on with a wrong password.
 *    Without a login there is nothing to lock out, so the requests go on.
 *
 * Logs contain error kinds, HTTP statuses and cause codes only: never the address, the login, a name or a value.
 */

import type { FetchLike } from "../../../core/http";
import type { CardStyle } from "../../../shared/appearance/cardStyle";
import { isOlderThan } from "../../../shared/content/wallClock";
import { CardOutput } from "../../../sourcekit/host/polling/cardOutput";
import { isCertificateFailure } from "../../../sourcekit/host/polling/failureReport";
import { OutageLog } from "../../../sourcekit/host/polling/outageLog";
import type { SourceLog } from "../../../sourcekit/host/polling/outageLog";
import { backoffDelay, PollLoop } from "../../../sourcekit/host/polling/pollLoop";
import type { PollState } from "../../../sourcekit/host/polling/pollLoop";
import { SourceApiError } from "../../../sourcekit/host/polling/sourceApiError";
import { messageCard } from "../../../sourcekit/messageCard";
import type { MessageCard } from "../../../sourcekit/messageCard";
import type { DataValue } from "../answer";
import { CUSTOMAPI_DEFAULT_STYLE } from "../model";
import type { CustomapiBody, CustomapiCard, CustomapiSetup } from "../model";
import { CustomapiError, requestAnswer } from "./api";
import { buildBody, changesWithTime, hasPickedValues, recordGraphs, seedGraphs } from "../body";
import { connectionText } from "../connection";
import type { Connection } from "../connection";
import { CustomapiHistory } from "../history";
import { limitedMatch } from "./limitedMatch";

/** First retry delay after a failure; doubles with every further failure of the same kind. */
export const RETRY_BASE_MS = 10_000;
/** Upper bound of the retry delay, unless the interval is longer. */
export const RETRY_MAX_MS = 60_000;
/** Consecutive failures before an existing card is marked outdated. */
export const STALE_AFTER_FAILURES = 3;
/** Delay of the refresh after the system resumed from sleep. */
export const RESUME_DELAY_MS = 5000;
/** How often a card with a condition that goes by the time is built again, when the interval is longer. */
export const REBUILD_MS = 30_000;
/** The longest wait an API can ask for with `Retry-After`. */
export const RETRY_AFTER_MAX_MS = 24 * 60 * 60 * 1000;

/** What the service needs from its environment. */
export interface CustomapiServiceDeps {
  readonly fetchFn: FetchLike;
  /** Called with every card that differs from the previous one. */
  readonly onCard: (card: CustomapiCard) => void;
  readonly log: SourceLog;
  /** Clock (injectable for tests). */
  readonly now?: () => number;
}

/** An answer and when it came. */
interface LastAnswer {
  readonly data: DataValue;
  readonly at: number;
}

/** What survives stop() and start() of a card as long as its address, login and interval stay the same. */
interface Memo {
  /** The connection and the interval, to compare. */
  readonly key: string;
  readonly history: CustomapiHistory;
  /** The failures in a row of this card, for the log. */
  readonly outage: OutageLog;
  last: LastAnswer | null;
  /** The login was refused: nothing more is asked with it. */
  refused: boolean;
  poll: PollState | null;
  /** The cards none of whose values the last answer had, as JSON. */
  mismatched: string | null;
  /** The failure on the display while there is no answer to show. */
  message: MessageCard | null;
}

interface Run {
  readonly id: string;
  readonly connection: Connection;
  readonly setup: CustomapiSetup;
  readonly abort: AbortController;
  readonly loop: PollLoop;
  readonly output: CardOutput<CustomapiCard>;
  readonly memo: Memo;
  /** The content of the last published card (republished with a new style). */
  body: CustomapiBody | null;
  /** Builds the card again in between, undefined when nothing on it goes by the time. */
  rebuild?: ReturnType<typeof setInterval>;
}

/** The polling service (one run at a time). */
export class CustomapiService {
  private readonly deps: CustomapiServiceDeps;
  private readonly now: () => number;
  private style: CardStyle = CUSTOMAPI_DEFAULT_STYLE;
  private roundSection = 0;
  private run: Run | null = null;
  /** What is kept of each card, by its id. */
  private readonly memos = new Map<string, Memo>();

  /** @param deps the environment (network, card sink, logger) */
  constructor(deps: CustomapiServiceDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
  }

  /**
   * Start (or restart) polling. The first card arrives through onCard, at once while the last answer is fresh.
   * @param id the card
   * @param connection the address and the login
   * @param setup what is shown
   * @param style the colours of the card
   * @param roundSection the section of the card that a round display shows
   */
  start(
    id: string,
    connection: Connection,
    setup: CustomapiSetup,
    style: CardStyle,
    roundSection: number,
  ): void {
    this.stop();
    const intervalMs = setup.intervalS * 1000;
    const key = `${intervalMs} ${connectionText(connection)}`;
    const kept = this.memos.get(id);
    const memo: Memo =
      kept?.key === key
        ? kept
        : {
            key,
            history: new CustomapiHistory(intervalMs),
            outage: new OutageLog(this.deps.log, "Custom API", this.now),
            last: null,
            refused: false,
            poll: null,
            mismatched: null,
            message: null,
          };
    this.memos.set(id, memo);
    this.style = style;
    this.roundSection = roundSection;
    const run: Run = {
      id,
      connection,
      setup,
      abort: new AbortController(),
      loop: new PollLoop({ cycle: () => this.cycle(run), now: this.now, internalErrors: "name" }),
      output: new CardOutput(this.deps.onCard),
      memo,
      body: null,
    };
    this.run = run;
    if (memo.refused) {
      this.publish(run, REFUSED);
      return;
    }
    if (changesWithTime(setup)) {
      run.rebuild = setInterval(() => {
        if (memo.last !== null) this.publishAnswer(run, memo.last);
      }, REBUILD_MS);
    }
    // Other values were picked since the answer had none: ask at once.
    const recheck =
      memo.poll?.lastErrorKind === "mismatch" && memo.mismatched !== JSON.stringify(setup.cards);
    const fresh = !recheck && memo.poll !== null && memo.poll.nextPollAt > this.now();
    if (memo.poll === null) run.loop.schedule(0);
    else run.loop.resume(recheck ? { ...memo.poll, nextPollAt: this.now(), pollDelayMs: 0 } : memo.poll);
    // An answer that is overdue waits for the next one; it is only shown when that fails.
    if (!fresh) return;
    if (memo.last !== null) {
      seedGraphs(memo.history, setup, memo.last.data, memo.last.at, limitedMatch());
      this.publishAnswer(run, memo.last);
    } else if (memo.message !== null) {
      // The next request can be an hour away: until then the display says what is wrong.
      this.publish(run, memo.message);
    }
  }

  /** Stop polling and cancel the request. */
  stop(): void {
    const run = this.run;
    if (!run) return;
    this.run = null;
    if (!run.memo.refused) run.memo.poll = run.loop.snapshot();
    run.loop.stop();
    clearInterval(run.rebuild);
    run.abort.abort();
  }

  /**
   * Forget the last answer and a refused login of a card (its address and login were saved again or deleted): the next
   * start asks at once.
   * @param id the card
   */
  forget(id: string): void {
    this.memos.delete(id);
  }

  /**
   * The editor got an answer at the stored address: a refused login or the wait after a failure is over. The graphs and
   * the last answer stay.
   * @param id the card
   */
  sampleAnswered(id: string): void {
    const memo = this.memos.get(id);
    if (memo === undefined) return;
    const run = this.run?.id === id ? this.run : null;
    const failures = run?.loop.failures ?? memo.poll?.failures ?? 0;
    if (!memo.refused && failures === 0) return;
    if (run) this.stop();
    memo.refused = false;
    memo.poll = null;
    if (run) this.start(id, run.connection, run.setup, this.style, this.roundSection);
  }

  /**
   * Change the colours and the section for the round display; the card on screen is republished right away (no
   * request).
   * @param style the new colours
   * @param roundSection the section of the card that a round display shows
   */
  setStyle(style: CardStyle, roundSection: number): void {
    this.style = style;
    this.roundSection = roundSection;
    const { run } = this;
    if (run?.body) this.publish(run, run.body);
  }

  /** Refresh shortly (after the system resumed from sleep), without cutting a running backoff short. */
  refreshSoon(): void {
    const { run } = this;
    if (run && !run.memo.refused) run.loop.refreshSoon(RESUME_DELAY_MS);
  }

  private publish(run: Run, body: CustomapiBody): void {
    run.body = body;
    run.output.publish({ style: this.style, roundSection: this.roundSection, body });
  }

  private isStale(run: Run, { at }: LastAnswer): boolean {
    const { failures } = run.loop;
    const now = this.now();
    // Also at the first failure when it was not asked for a while (another source was on the display).
    const oldAfterMs = STALE_AFTER_FAILURES * Math.max(run.setup.intervalS * 1000, RETRY_MAX_MS);
    // After a failure it counts how old the answer will be when the next one can come (`Retry-After`).
    const until = failures > 0 ? Math.max(now, run.loop.snapshot().nextPollAt) : now;
    return failures >= STALE_AFTER_FAILURES || isOlderThan(at, oldAfterMs, until);
  }

  private publishAnswer(run: Run, last: LastAnswer): void {
    const stale = this.isStale(run, last);
    this.publish(run, buildBody(run.setup, last.data, run.memo.history, this.now(), stale, limitedMatch()));
  }

  private async cycle(run: Run): Promise<void> {
    const { memo, setup } = run;
    try {
      const { data } = await requestAnswer(this.deps.fetchFn, run.connection, run.abort.signal);
      if (this.run !== run) return;
      if (!hasPickedValues(setup, data)) throw new SourceApiError("Custom API request", "mismatch", 0);
      const last = { data, at: this.now() };
      recordGraphs(memo.history, setup, data, last.at, limitedMatch());
      // Built first: only an answer that makes a card is a success and may be shown again later.
      const body = buildBody(setup, data, memo.history, last.at, false, limitedMatch());
      memo.last = last;
      run.loop.succeeded();
      memo.outage.answered();
      this.publish(run, body);
      run.loop.schedule(setup.intervalS * 1000);
    } catch (error) {
      if (this.run !== run) return;
      this.handleFailure(run, error);
    }
  }

  private handleFailure(run: Run, error: unknown): void {
    const { memo, loop } = run;
    const { kind, report } = loop.noteFailure(error);
    if (kind === "refused" && run.connection.login.type !== "none") {
      memo.outage.failed(kind, report, "stopped until the login is saved or a sample with it is loaded");
      memo.refused = true;
      memo.last = null;
      this.publish(run, REFUSED);
      return;
    }
    memo.outage.failed(kind, report);
    loop.countFailure();
    const outdated = loop.failures >= STALE_AFTER_FAILURES;
    if (kind === "mismatch") {
      memo.mismatched = JSON.stringify(run.setup.cards);
      // Values that are gone are not shown as merely outdated: the card has to say that they will not come back.
      if (outdated) memo.last = null;
    }
    // Planned before the card: nothing that goes wrong with it can end the retries.
    loop.backOff(retryDelay(kind, error, run.setup.intervalS * 1000, loop.kindFailures));
    if (memo.last === null) {
      memo.message = failureMessage(kind, error);
      this.publish(run, memo.message);
    } else if (run.body === null || this.isStale(run, memo.last)) this.publishAnswer(run, memo.last);
  }
}

/**
 * The wait after a failure.
 * @param kind the failure category
 * @param error the failure itself
 * @param intervalMs the interval of the user
 * @param failures failures of this kind in a row
 * @returns the wait in ms
 */
function retryDelay(kind: string, error: unknown, intervalMs: number, failures: number): number {
  const longest = Math.max(RETRY_MAX_MS, intervalMs);
  const backoff = kind === "rate" ? longest : backoffDelay(RETRY_BASE_MS, longest, failures);
  // An API that answers is not asked more often than the user set; one that is away is looked for sooner.
  const answered =
    kind === "mismatch" || kind === "redirect" || (error instanceof SourceApiError && error.status !== 0);
  const asked = error instanceof CustomapiError ? (error.retryAfterMs ?? 0) : 0;
  return Math.max(backoff, answered ? intervalMs : 0, Math.min(asked, RETRY_AFTER_MAX_MS));
}

/** Shown from a refused login until the connection is saved again or a sample of the stored one was answered. */
const REFUSED = messageCard(
  "unauthorized",
  "Login refused",
  "Edit the content source in Glimmer and save its login again. Nothing is asked until then.",
);

/**
 * The message for a failure without anything to show.
 * @param kind the failure category
 * @param error the failure itself (a certificate problem gets a text of its own)
 * @returns the message card
 */
function failureMessage(kind: string, error: unknown): MessageCard {
  if (isCertificateFailure(error)) {
    return messageCard(
      "offline",
      "Trusted certificate needed",
      "The certificate of this address is not trusted. Set up a trusted one. Retrying automatically.",
    );
  }
  const status = error instanceof SourceApiError ? error.status : 0;
  switch (kind) {
    case "mismatch":
      return messageCard(
        "unsupported",
        "Values not found",
        "The picked values are no longer in the answer. Edit the content source in Glimmer. Retrying automatically.",
      );
    // Only without a login: a refused login has a message of its own (REFUSED).
    case "refused":
      return status === 401
        ? messageCard(
            "unauthorized",
            "Login needed",
            "The API wants a login. Edit the content source in Glimmer to enter it. Retrying automatically.",
          )
        : messageCard(
            "forbidden",
            "Access denied",
            `The API denies access (${status}). Retrying automatically.`,
          );
    case "redirect":
      return messageCard(
        "unsupported",
        "The address redirects",
        "Edit the content source in Glimmer and enter the address it leads to. Retrying automatically.",
      );
    case "network":
      return messageCard(
        "offline",
        "API unreachable",
        "Check the address and the network. Retrying automatically.",
      );
    case "notFound":
      return messageCard(
        "not-found",
        "Nothing at this address",
        "Edit the content source in Glimmer to check its address. Retrying automatically.",
      );
    case "rate":
      return messageCard(
        "rate-limited",
        "Too many requests",
        "Set a longer interval. Retrying automatically.",
      );
    case "html":
      return messageCard(
        "unsupported",
        "A web page, no data",
        "The address leads to a page, maybe a login. JSON or XML is needed. Retrying automatically.",
      );
    case "tooLarge":
      return messageCard(
        "unsupported",
        "Answer too large",
        "Use an address with less data. Retrying automatically.",
      );
    case "shape":
      return messageCard(
        "unsupported",
        "Not readable",
        "The answer is neither JSON nor XML. Retrying automatically.",
      );
    case "server":
      return messageCard("unresponsive", `API error (${status})`, "Retrying automatically.");
    default:
      return messageCard("internal", "Custom API unavailable", "Retrying automatically.");
  }
}
