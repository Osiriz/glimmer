/**
 * Polls the Pi-hole API while the Pi-hole content mode is active and publishes a new card
 * whenever it changed.
 *
 * Resource budget (the app runs permanently):
 *  - Nothing runs while the mode is inactive (stop() cancels the timer and the in-flight request
 *    and closes the session, so its seat on the Pi-hole is free again).
 *  - Seven small requests per cycle, every 30 seconds (the server is the user's own, on the LAN).
 *    The session is opened once per run and reused; Pi-hole extends it with every request.
 *  - Unchanged cards are not published, so the display is not touched. The card holds rounded
 *    values, but the counters of a busy network move all the time: one repaint per cycle is the
 *    price of a live counter.
 *  - A failed refresh keeps showing the last numbers; after a few failures in a row they are marked
 *    outdated. Only a missing or rejected password or a failure before the first success replaces
 *    the card by a message.
 *  - A rejected password stops the polling: the user has to fix it, start() runs again after saving.
 *
 * Logs contain error kinds, HTTP statuses and cause codes only — never passwords, session ids, URLs or values.
 */

import { buildStatusCard } from "../model";
import { messageCard } from "../../../sourcekit/messageCard";
import type { PiholeCard, PiholeData } from "../model";
import { PIHOLE_POLL_INTERVAL_MS } from "../intervals";
import { PiholeApi, closePiholeSession } from "./api";
import type { FetchLike } from "../../../core/http";
import { isCertificateFailure } from "../../../sourcekit/host/polling/failureReport";
import { CardOutput } from "../../../sourcekit/host/polling/cardOutput";
import { backoffDelay, PollLoop } from "../../../sourcekit/host/polling/pollLoop";
import { OutageLog } from "../../../sourcekit/host/polling/outageLog";
import type { SourceLog } from "../../../sourcekit/host/polling/outageLog";
import { SectionLog } from "../../../sourcekit/host/polling/sectionLog";
import type { MissingSection } from "../../../sourcekit/host/polling/sectionLog";

/** Interval between two successful refreshes. */
export const POLL_INTERVAL_MS = PIHOLE_POLL_INTERVAL_MS;
/** First retry delay after a failure; doubles with every further failure of the same kind. */
export const RETRY_BASE_MS = 10_000;
/** First retry delay when Pi-hole limits the logins or has no free session left. */
export const RATE_RETRY_BASE_MS = 60_000;
/** Upper bound of the retry delay. */
export const RETRY_MAX_MS = 300_000;
/** Consecutive failures before an existing card is marked outdated. */
export const STALE_AFTER_FAILURES = 3;
/** Delay of the refresh after the system resumed from sleep. */
export const RESUME_DELAY_MS = 5000;

/** What the service needs from its environment. */
export interface PiholeServiceDeps {
  /** Reads the stored password (null when none). */
  readonly loadPassword: () => Promise<string | null>;
  readonly fetchFn: FetchLike;
  /** Called with every card that differs from the previous one. */
  readonly onCard: (card: PiholeCard) => void;
  readonly log: SourceLog;
  /** Clock (injectable for tests). */
  readonly now?: () => number;
}

interface Run {
  readonly origin: string;
  readonly abort: AbortController;
  readonly loop: PollLoop;
  readonly output: CardOutput<PiholeCard>;
  /** The session id of this run (null until the first login succeeded). */
  sid: string | null;
  /** The last successful answers (kept to show them as outdated on failures). */
  last: PiholeData | null;
}

/** The polling service (one run at a time). */
export class PiholeService {
  private readonly deps: PiholeServiceDeps;
  private readonly now: () => number;
  private readonly outage: OutageLog;
  private readonly sections: SectionLog;
  /** The server of the last start: another one starts a new outage in the log. */
  private origin: string | null = null;
  private run: Run | null = null;

  /**
   * @param deps the environment (password, network, card sink, logger)
   */
  constructor(deps: PiholeServiceDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
    this.outage = new OutageLog(deps.log, "Pi-hole", this.now);
    this.sections = new SectionLog(deps.log, "Pi-hole");
  }

  /**
   * Start (or restart) polling; the first card arrives asynchronously through onCard.
   * @param origin the normalized server origin (`http://host[:port]`)
   */
  start(origin: string): void {
    void this.stop();
    if (this.origin !== origin) this.secretChanged();
    this.origin = origin;
    const run: Run = {
      origin,
      abort: new AbortController(),
      loop: new PollLoop({ cycle: () => this.cycle(run), now: this.now, internalErrors: "message" }),
      output: new CardOutput(this.deps.onCard),
      sid: null,
      last: null,
    };
    this.run = run;
    run.loop.schedule(0);
  }

  /**
   * Stop polling, cancel the in-flight request and close the session.
   * @returns resolves once the session is closed (the app waits for it before it quits; bounded by the logout timeout)
   */
  async stop(): Promise<void> {
    const run = this.run;
    if (!run) return;
    this.run = null;
    run.loop.stop();
    run.abort.abort();
    // A cycle that is still logging in has no id yet; its session ends by itself after its validity.
    if (run.sid !== null) await closePiholeSession(this.deps.fetchFn, run.origin, run.sid);
  }

  /** Start anew in the log: the password or the server changed, so the next failure is a new one. */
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
      const password = await this.deps.loadPassword();
      if (this.run !== run) return;
      if (!password) {
        run.output.publish(
          messageCard(
            "no-credential",
            "No password",
            "Please enter the Pi-hole password under Content → Pi-hole.",
          ),
        );
        return;
      }
      const { data, missing } = await this.refresh(run, password);
      if (this.run !== run) return;
      // Built first: only an answer that makes a card is a success and may be shown again later.
      const card = buildStatusCard(data, false, this.now());
      run.last = data;
      run.loop.succeeded();
      this.outage.answered();
      this.sections.report(missing);
      run.output.publish(card);
      run.loop.schedule(POLL_INTERVAL_MS);
    } catch (error) {
      if (this.run !== run) return;
      this.handleFailure(run, error);
    }
  }

  /**
   * One refresh with the session of the run; a session opened by it is kept for the next one.
   * @param run the current run
   * @param password the stored password
   * @returns the answers and the sections that are missing
   */
  private async refresh(
    run: Run,
    password: string,
  ): Promise<{ data: PiholeData; missing: readonly MissingSection[] }> {
    const sidBefore = run.sid;
    const api = new PiholeApi(this.deps.fetchFn, run.origin, password, run.abort.signal, sidBefore);
    try {
      const data = await api.status();
      return { data, missing: api.missing };
    } finally {
      run.sid = api.sid;
      // stop() ran while the login was under way: it could not know this session, so close it here.
      if (this.run !== run && sidBefore === null && api.sid !== null) {
        void closePiholeSession(this.deps.fetchFn, run.origin, api.sid);
      }
    }
  }

  private handleFailure(run: Run, error: unknown): void {
    const { kind, report } = run.loop.noteFailure(error);
    if (kind === "auth") {
      this.outage.failed(kind, report, "stopped until the password is saved or the card is loaded again");
      // Retrying with the same password is pointless; the user has to fix it (saving restarts the service).
      run.output.publish(
        messageCard(
          "unauthorized",
          "Password rejected",
          "Pi-hole refused the password. Check it (an application password works too), then save it again.",
        ),
      );
      void this.stop();
      return;
    }

    this.outage.failed(kind, report);
    run.loop.countFailure();
    // Planned before the card: nothing that goes wrong with it can end the retries.
    const base = kind === "rate" ? RATE_RETRY_BASE_MS : RETRY_BASE_MS;
    run.loop.backOff(backoffDelay(base, RETRY_MAX_MS, run.loop.kindFailures));
    if (run.last === null) {
      run.output.publish(failureMessage(kind, error));
    } else if (run.loop.failures >= STALE_AFTER_FAILURES) {
      run.output.publish(buildStatusCard(run.last, true, this.now()));
    }
  }
}

/**
 * The message card for a failure before any data arrived.
 * @param kind the failure category (not auth)
 * @param error the failure itself (a certificate problem gets a card of its own)
 * @returns the message card
 */
function failureMessage(kind: string, error: unknown): PiholeCard {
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
        "Pi-hole unreachable",
        "Check the address and the network. Retrying automatically.",
      );
    case "rate":
      return messageCard(
        "rate-limited",
        "Pi-hole is limiting logins",
        "Too many logins or sessions. Retrying automatically.",
      );
    case "shape":
    case "internal":
      return messageCard("internal", "Pi-hole unavailable", "Unexpected answer. Retrying automatically.");
    default:
      return messageCard("unresponsive", "Pi-hole is not responding", "Retrying automatically.");
  }
}
