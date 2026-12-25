/**
 * Polls the AdGuard Home API while the AdGuard Home content mode is active and publishes a new
 * card whenever it changed.
 *
 * Resource budget (the app runs permanently):
 *  - Nothing runs while the mode is inactive (stop() cancels the timer and the in-flight requests).
 *  - Four small requests per cycle, every 30 seconds (the server is the user's own, on the LAN).
 *  - Unchanged cards are not published, so the display is not touched. The card holds rounded
 *    values, but the counters of a busy network move all the time: one repaint per cycle is the
 *    price of a live counter.
 *  - A failed refresh keeps showing the last numbers; after a few failures in a row they are marked
 *    outdated. Only a refused login or a failure before the first success replaces the card by a message.
 *  - A refused login stops the polling: every further attempt would count towards the block that
 *    AdGuard Home puts on this address. The user has to fix it, start() runs again after saving.
 *
 * Logs contain error kinds, HTTP statuses and cause codes only — never logins, URLs, domains or clients.
 */

import { buildStatusCard, hasStatistics } from "../model";
import { messageCard } from "../../../sourcekit/messageCard";
import type { AdguardhomeCard, AdguardhomeData } from "../model";
import { ADGUARDHOME_POLL_INTERVAL_MS } from "../intervals";
import { AdguardhomeApi } from "./api";
import type { FetchLike } from "../../../core/http";
import { isCertificateFailure } from "../../../sourcekit/host/polling/failureReport";
import { CardOutput } from "../../../sourcekit/host/polling/cardOutput";
import { backoffDelay, PollLoop } from "../../../sourcekit/host/polling/pollLoop";
import { OutageLog } from "../../../sourcekit/host/polling/outageLog";
import type { SourceLog } from "../../../sourcekit/host/polling/outageLog";
import { SectionLog } from "../../../sourcekit/host/polling/sectionLog";

/** Interval between two successful refreshes. */
export const POLL_INTERVAL_MS = ADGUARDHOME_POLL_INTERVAL_MS;
/** First retry delay after a failure; doubles with every further failure of the same kind. */
export const RETRY_BASE_MS = 10_000;
/** Upper bound of the retry delay. */
export const RETRY_MAX_MS = 300_000;
/** Consecutive failures before an existing card is marked outdated. */
export const STALE_AFTER_FAILURES = 3;
/** Delay of the refresh after the system resumed from sleep. */
export const RESUME_DELAY_MS = 5000;

/** What the service needs from its environment. */
export interface AdguardhomeServiceDeps {
  /** Reads the stored login, `user:password` (null when there is none for this server). */
  readonly loadLogin: () => Promise<string | null>;
  readonly fetchFn: FetchLike;
  /** Called with every card that differs from the previous one. */
  readonly onCard: (card: AdguardhomeCard) => void;
  readonly log: SourceLog;
  /** Clock (injectable for tests). */
  readonly now?: () => number;
}

interface Run {
  readonly api: AdguardhomeApi;
  readonly abort: AbortController;
  readonly loop: PollLoop;
  readonly output: CardOutput<AdguardhomeCard>;
  /** Whether the last request carried a login. */
  hasLogin: boolean;
  /** The last successful answers (kept to show them as outdated on failures). */
  last: AdguardhomeData | null;
}

/** The polling service (one run at a time). */
export class AdguardhomeService {
  private readonly deps: AdguardhomeServiceDeps;
  private readonly now: () => number;
  private readonly outage: OutageLog;
  private readonly sections: SectionLog;
  /** The server of the last start: another one starts a new outage in the log. */
  private origin: string | null = null;
  private run: Run | null = null;

  /**
   * @param deps the environment (login, network, card sink, logger)
   */
  constructor(deps: AdguardhomeServiceDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
    this.outage = new OutageLog(deps.log, "AdGuard Home", this.now);
    this.sections = new SectionLog(deps.log, "AdGuard Home");
  }

  /**
   * Start (or restart) polling; the first card arrives asynchronously through onCard.
   * @param origin the normalized server origin (`http://host[:port]`)
   */
  start(origin: string): void {
    this.stop();
    if (this.origin !== origin) this.secretChanged();
    this.origin = origin;
    const abort = new AbortController();
    const run: Run = {
      api: new AdguardhomeApi(this.deps.fetchFn, { origin, signal: abort.signal, now: this.now }),
      abort,
      loop: new PollLoop({ cycle: () => this.cycle(run), now: this.now, internalErrors: "message" }),
      output: new CardOutput(this.deps.onCard),
      hasLogin: false,
      last: null,
    };
    this.run = run;
    run.loop.schedule(0);
  }

  /** Stop polling and cancel the in-flight requests. */
  stop(): void {
    const run = this.run;
    if (!run) return;
    this.run = null;
    run.loop.stop();
    run.abort.abort();
  }

  /** Start anew in the log: the login or the server changed, so the next failure is a new one. */
  secretChanged(): void {
    this.outage.reset();
    this.sections.reset();
  }

  /** Refresh shortly (after the system resumed from sleep), without cutting a running backoff short. */
  refreshSoon(): void {
    this.run?.loop.refreshSoon(RESUME_DELAY_MS);
  }

  private async cycle(run: Run): Promise<void> {
    try {
      const login = await this.deps.loadLogin();
      if (this.run !== run) return;
      run.hasLogin = login !== null;
      const data = await run.api.status(login);
      if (this.run !== run) return;
      // Built first: only an answer that makes a card is a success and may be shown again later.
      const card = buildCard(data, false);
      run.last = data;
      run.loop.succeeded();
      this.outage.answered();
      this.sections.report(run.api.missing);
      run.output.publish(card);
      run.loop.schedule(POLL_INTERVAL_MS);
    } catch (error) {
      if (this.run !== run) return;
      this.handleFailure(run, error);
    }
  }

  private handleFailure(run: Run, error: unknown): void {
    const { kind, report } = run.loop.noteFailure(error);
    if (kind === "auth") {
      this.outage.failed(kind, report, "stopped until the login is saved or the card is loaded again");
      run.output.publish(loginMessage(run.hasLogin));
      this.stop();
      return;
    }

    this.outage.failed(kind, report);
    run.loop.countFailure();
    // Planned before the card: nothing that goes wrong with it can end the retries.
    run.loop.backOff(backoffDelay(RETRY_BASE_MS, RETRY_MAX_MS, run.loop.kindFailures));
    if (run.last === null) {
      run.output.publish(failureMessage(kind, error));
    } else if (run.loop.failures >= STALE_AFTER_FAILURES) {
      run.output.publish(buildCard(run.last, true));
    }
  }
}

/**
 * The card for the answers of a refresh.
 * @param data the answers
 * @param stale true when they are from an earlier refresh
 * @returns the status card, or a message when AdGuard Home keeps no statistics
 */
function buildCard(data: AdguardhomeData, stale: boolean): AdguardhomeCard {
  if (hasStatistics(data)) return buildStatusCard(data, stale);
  return messageCard(
    "unsupported",
    "Statistics are off",
    "Turn them on in AdGuard Home under Settings → General settings. Checking again automatically.",
  );
}

/**
 * The message card for a refused login.
 * @param hasLogin whether one was sent
 * @returns the message card
 */
function loginMessage(hasLogin: boolean): AdguardhomeCard {
  return hasLogin
    ? messageCard(
        "unauthorized",
        "Login refused",
        "Check the username and password, then save them again. After several failed logins, AdGuard Home blocks this device for a while (15 minutes by default).",
      )
    : messageCard(
        "no-credential",
        "Login needed",
        "Please enter the username and password under Content → AdGuard Home.",
      );
}

/**
 * The message card for a failure before any data arrived.
 * @param kind the failure category (not auth)
 * @param error the failure itself (a certificate problem gets a card of its own)
 * @returns the message card
 */
function failureMessage(kind: string, error: unknown): AdguardhomeCard {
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
        "AdGuard Home unreachable",
        "Check the address and the network. Retrying automatically.",
      );
    case "shape":
    case "internal":
      return messageCard(
        "internal",
        "AdGuard Home unavailable",
        "Unexpected answer. Retrying automatically.",
      );
    default:
      return messageCard("unresponsive", "AdGuard Home is not responding", "Retrying automatically.");
  }
}
