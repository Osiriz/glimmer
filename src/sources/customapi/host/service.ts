/**
 * Asks the API of the user while the content mode is active and publishes a new card whenever it changed.
 *
 * Resource budget (the app runs permanently):
 *  - Nothing runs while the mode is inactive (stop() cancels the timer and the request).
 *  - One request per interval. The last answer is kept over stop()/start() (D25), so the change between content sources
 *    asks no more often than the interval; so is the history of the graphs.
 *  - Unchanged cards are not published, so the display is not touched.
 *  - A failed request keeps the last card; after a few failures in a row it is marked as outdated.
 *  - A refused login ends the requests until {@link CustomapiService.forget}: some servers lock out an address that
 *    goes on with a wrong password.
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
import { messageCard } from "../../../sourcekit/messageCard";
import type { MessageCard } from "../../../sourcekit/messageCard";
import type { DataValue } from "../answer";
import { CUSTOMAPI_DEFAULT_STYLE } from "../model";
import type { CustomapiBody, CustomapiCard, CustomapiSetup } from "../model";
import { requestAnswer } from "./api";
import { buildBody, recordGraphs } from "../body";
import { connectionText } from "../connection";
import type { Connection } from "../connection";
import { CustomapiHistory } from "../history";

/** First retry delay after a failure; doubles with every further failure of the same kind. */
export const RETRY_BASE_MS = 10_000;
/** Upper bound of the retry delay, unless the interval is longer. */
export const RETRY_MAX_MS = 60_000;
/** Consecutive failures before an existing card is marked outdated. */
export const STALE_AFTER_FAILURES = 3;
/** Delay of the refresh after the system resumed from sleep. */
export const RESUME_DELAY_MS = 5000;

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

/** What survives stop() and start() as long as the address, the login and the interval stay the same. */
interface Memo {
  /** The connection and the interval, to compare. */
  readonly key: string;
  readonly history: CustomapiHistory;
  last: LastAnswer | null;
  /** The login was refused: nothing more is asked with it. */
  refused: boolean;
  poll: PollState | null;
}

interface Run {
  readonly connection: Connection;
  readonly setup: CustomapiSetup;
  readonly abort: AbortController;
  readonly loop: PollLoop;
  readonly output: CardOutput<CustomapiCard>;
  readonly memo: Memo;
  /** The content of the last published card (republished with a new style). */
  body: CustomapiBody | null;
}

/** The polling service (one run at a time). */
export class CustomapiService {
  private readonly deps: CustomapiServiceDeps;
  private readonly now: () => number;
  private readonly outage: OutageLog;
  private style: CardStyle = CUSTOMAPI_DEFAULT_STYLE;
  private run: Run | null = null;
  private memo: Memo | null = null;

  /** @param deps the environment (network, card sink, logger) */
  constructor(deps: CustomapiServiceDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
    this.outage = new OutageLog(deps.log, "Custom API", this.now);
  }

  /**
   * Start (or restart) polling. The first card arrives through onCard, at once while the last answer is fresh.
   * @param connection the address and the login
   * @param setup what is shown
   * @param style the colours of the card
   */
  start(connection: Connection, setup: CustomapiSetup, style: CardStyle): void {
    this.stop();
    const intervalMs = setup.intervalS * 1000;
    const key = `${intervalMs} ${connectionText(connection)}`;
    if (this.memo?.key !== key) {
      this.outage.reset();
      this.memo = { key, history: new CustomapiHistory(intervalMs), last: null, refused: false, poll: null };
    }
    const { memo } = this;
    this.style = style;
    const run: Run = {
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
    const fresh = memo.poll !== null && memo.poll.nextPollAt > this.now();
    if (memo.poll === null) run.loop.schedule(0);
    else run.loop.resume(memo.poll);
    // An answer that is overdue waits for the next one; it is only shown when that fails.
    if (memo.last !== null && fresh) this.publishAnswer(run, memo.last);
  }

  /** Stop polling and cancel the request. */
  stop(): void {
    const run = this.run;
    if (!run) return;
    this.run = null;
    if (!run.memo.refused) run.memo.poll = run.loop.snapshot();
    run.loop.stop();
    run.abort.abort();
  }

  /** Forget the last answer and a refused login (the address and the login were saved again or deleted): the next start asks at once. */
  forget(): void {
    this.memo = null;
  }

  /** The API took the stored login again (the editor asked it): a refusal from before is over. */
  loginAccepted(): void {
    if (this.memo?.refused !== true) return;
    this.memo = null;
    if (this.run) this.start(this.run.connection, this.run.setup, this.style);
  }

  /**
   * Change the colours; the card on screen is republished right away (no request).
   * @param style the new colours
   */
  setStyle(style: CardStyle): void {
    this.style = style;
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
    run.output.publish({ style: this.style, body });
  }

  private publishAnswer(run: Run, { data, at }: LastAnswer): void {
    const now = this.now();
    // Also at the first failure when it was not asked for a while (another source was on the display).
    const oldAfterMs = STALE_AFTER_FAILURES * Math.max(run.setup.intervalS * 1000, RETRY_MAX_MS);
    const stale = run.loop.failures >= STALE_AFTER_FAILURES || isOlderThan(at, oldAfterMs, now);
    this.publish(run, buildBody(run.setup, data, run.memo.history, now, stale));
  }

  private async cycle(run: Run): Promise<void> {
    const { memo, setup } = run;
    try {
      const { data } = await requestAnswer(this.deps.fetchFn, run.connection, run.abort.signal);
      if (this.run !== run) return;
      const last = { data, at: this.now() };
      recordGraphs(memo.history, setup, data, last.at);
      // Built first: only an answer that makes a card is a success and may be shown again later.
      const body = buildBody(setup, data, memo.history, last.at, false);
      memo.last = last;
      run.loop.succeeded();
      this.outage.answered();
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
    this.outage.failed(kind, report);
    if (kind === "refused") {
      memo.refused = true;
      memo.last = null;
      this.publish(run, REFUSED);
      return;
    }
    loop.countFailure();
    // Planned before the card: nothing that goes wrong with it can end the retries.
    const longest = Math.max(RETRY_MAX_MS, run.setup.intervalS * 1000);
    loop.backOff(kind === "rate" ? longest : backoffDelay(RETRY_BASE_MS, longest, loop.kindFailures));
    if (memo.last === null) this.publish(run, failureMessage(kind, error));
    else if (run.body === null || loop.failures >= STALE_AFTER_FAILURES) this.publishAnswer(run, memo.last);
  }
}

/** Shown from a refused login until the connection is saved again or a sample of the stored one was answered. */
const REFUSED = messageCard(
  "unauthorized",
  "Login refused",
  "Check the login under Content → Custom API and save it. Nothing is asked until then.",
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
  switch (kind) {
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
        "Check the address under Content → Custom API. Retrying automatically.",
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
      return messageCard("unresponsive", "The API reports an error", "Retrying automatically.");
    default:
      return messageCard("internal", "Custom API unavailable", "Retrying automatically.");
  }
}
