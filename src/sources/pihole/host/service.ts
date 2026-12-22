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
 * Logs contain error kinds and HTTP statuses only — never passwords, session ids, URLs or values.
 */

import { buildStatusCard } from "../model";
import { messageCard } from "../../../sourcekit/messageCard";
import type { PiholeCard, PiholeData } from "../model";
import { PIHOLE_POLL_INTERVAL_MS } from "../intervals";
import { PiholeApi, closePiholeSession } from "./api";
import type { FetchLike } from "../../../core/http";
import { CardOutput } from "../../../sourcekit/host/polling/cardOutput";
import { backoffDelay, PollLoop } from "../../../sourcekit/host/polling/pollLoop";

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
  readonly log: { info(message: string): void; warn(message: string): void };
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
  private run: Run | null = null;

  /**
   * @param deps the environment (password, network, card sink, logger)
   */
  constructor(deps: PiholeServiceDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
  }

  /**
   * Start (or restart) polling; the first card arrives asynchronously through onCard.
   * @param origin the normalized server origin (`http://host[:port]`)
   */
  start(origin: string): void {
    void this.stop();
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
      const data = await this.refresh(run, password);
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

  /**
   * One refresh with the session of the run; a session opened by it is kept for the next one.
   * @param run the current run
   * @param password the stored password
   * @returns the answers
   */
  private async refresh(run: Run, password: string): Promise<PiholeData> {
    const sidBefore = run.sid;
    const api = new PiholeApi(this.deps.fetchFn, run.origin, password, run.abort.signal, sidBefore);
    try {
      return await api.status();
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
    if (report !== null) this.deps.log.warn(`Pi-hole: request failed (${report}).`);

    if (kind === "auth") {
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

    run.loop.countFailure();
    if (run.last === null) {
      run.output.publish(failureMessage(kind));
    } else if (run.loop.failures >= STALE_AFTER_FAILURES) {
      run.output.publish(buildStatusCard(run.last, true, this.now()));
    }
    const base = kind === "rate" ? RATE_RETRY_BASE_MS : RETRY_BASE_MS;
    const delay = backoffDelay(base, RETRY_MAX_MS, run.loop.kindFailures);
    run.loop.backOff(delay);
  }
}

/**
 * The message card for a failure before any data arrived.
 * @param kind the failure category (not auth)
 * @returns the message card
 */
function failureMessage(kind: string): PiholeCard {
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
