/**
 * Polls the LibreHardwareMonitor web server while its content mode is active
 * and publishes a new card whenever it changed.
 *
 * LibreHardwareMonitor is a separate app on this PC (or one in the LAN). Unlike
 * the other sources its API is often not there yet: after a Windows login this
 * app may autostart before LibreHardwareMonitor, or its web server is switched
 * off. The service therefore never gives up on an unreachable server: it shows
 * a "waiting" card and keeps trying, quickly at first, then at a slower pace.
 *
 * Resource budget (the app runs permanently):
 *  - Nothing runs while the mode is inactive (stop() cancels the timer and the in-flight request).
 *  - ONE local request every 2 seconds while the server answers (it refreshes its sensors every second).
 *  - Unchanged cards are not published, so the display is not touched. The card holds rounded values.
 *  - A failed refresh keeps showing the last numbers; after a few failures they are marked stale and
 *    after LOST_AFTER_MS without an answer the waiting card returns.
 *  - A rejected login stops the polling: the user has to fix it, start() runs again after saving.
 *  - No memo across stop()/start() (D25): the server is local and has no rate limit. The load history
 *    (graphs of the CPU, GPU, RAM and Network card, drawn where the page finds room) starts empty with every
 *    start, too.
 *  - The history is optional (off by default): while it is off nothing is recorded and the card carries
 *    no history; turning it off drops what was recorded, turning it on starts an empty history.
 *
 * Logs contain error kinds, HTTP statuses and cause codes only — never the login, host or values.
 */

import { LHM_DEFAULT_LAYOUT, LHM_DEFAULT_STYLE, buildLhmStatus } from "../model";
import { messageCard } from "../../../sourcekit/messageCard";
import type { LhmBody, LhmCard, LhmLayout, LhmStatusCard, LhmTree } from "../model";
import type { CardStyle } from "../../../shared/appearance/cardStyle";
import { LHM_POLL_INTERVAL_MS } from "../intervals";
import { isOlderThan } from "../../../shared/content/wallClock";
import type { FetchLike } from "../../../core/http";
import { CardOutput } from "../../../sourcekit/host/polling/cardOutput";
import { backoffDelay, PollLoop } from "../../../sourcekit/host/polling/pollLoop";
import { LhmApi } from "./api";
import { LhmHistoryLog } from "./history";
import { OutageLog } from "../../../sourcekit/host/polling/outageLog";
import type { SourceLog } from "../../../sourcekit/host/polling/outageLog";

/** Interval between two successful refreshes. */
export const POLL_INTERVAL_MS = LHM_POLL_INTERVAL_MS;
/** Retry interval while waiting for the server during the first WAIT_FAST_PERIOD_MS. */
export const WAIT_RETRY_MS = 3000;
/** How long the server is retried at the fast pace (covers a normal Windows login with autostart). */
export const WAIT_FAST_PERIOD_MS = 120_000;
/** Retry interval while waiting after that. */
export const WAIT_SLOW_RETRY_MS = 15_000;
/** Consecutive failures before an existing card is marked stale. */
export const STALE_AFTER_FAILURES = 3;
/** Time without an answer after which the last numbers give way to the waiting card. */
export const LOST_AFTER_MS = 30_000;
/** First retry delay after a foreign answer; doubles with every further one. */
export const RETRY_BASE_MS = 5000;
/** Upper bound of that delay. */
export const RETRY_MAX_MS = 60_000;
/** Delay of the refresh after the system resumed from sleep. */
export const RESUME_DELAY_MS = 2000;

/** What the service needs from its environment. */
export interface LhmServiceDeps {
  /** Reads the stored login (`user:password`, null when none). */
  readonly loadLogin: () => Promise<string | null>;
  readonly fetchFn: FetchLike;
  /** Called with every card that differs from the previous one. */
  readonly onCard: (card: LhmCard) => void;
  readonly log: SourceLog;
  /** Clock (injectable for tests). */
  readonly now?: () => number;
}

interface Run {
  readonly origin: string;
  readonly abort: AbortController;
  readonly loop: PollLoop;
  readonly output: CardOutput<LhmCard>;
  /** The last good answer (kept to show it as stale on failures). */
  lastTree: LhmTree | null;
  /** Load and temperature of every successful poll of this run. */
  history: LhmHistoryLog;
  lastSuccessAt: number;
  /** Since when the waiting card is shown (null while data is shown). */
  waitingSince: number | null;
  /** The content of the last published card (republished with a new style). */
  body: LhmBody | null;
}

/** The waiting card: the server is not reachable (yet). */
export const WAITING_CARD: LhmBody = messageCard(
  "offline",
  "Waiting for LibreHardwareMonitor API...",
  "Start LibreHardwareMonitor and turn on Options › Remote Web Server › Run. Retrying automatically.",
);

/** The waiting card for an https:// address: LibreHardwareMonitor sits behind a reverse proxy. */
export const WAITING_PROXY_CARD: LhmBody = messageCard(
  "offline",
  "Waiting for LibreHardwareMonitor API...",
  "Check that LibreHardwareMonitor runs and that the HTTPS proxy is reachable with a certificate Windows trusts. Retrying automatically.",
);

/** The polling service (one run at a time). */
export class LhmService {
  private readonly deps: LhmServiceDeps;
  private readonly now: () => number;
  private readonly outage: OutageLog;
  /** The server of the last start: another one starts a new outage in the log. */
  private origin: string | null = null;
  private run: Run | null = null;
  private style: CardStyle = LHM_DEFAULT_STYLE;
  private layout: LhmLayout = LHM_DEFAULT_LAYOUT;
  private historyOn = false;

  /**
   * @param deps the environment (login, network, card sink, logger)
   */
  constructor(deps: LhmServiceDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
    this.outage = new OutageLog(deps.log, "LibreHardwareMonitor", this.now);
  }

  /**
   * Start (or restart) polling; the first card arrives asynchronously through onCard.
   * @param origin the normalized server origin (`http://host:port`)
   * @param style the colours of the card
   * @param layout the cards on the screen
   * @param history whether the history graphs are recorded and drawn
   */
  start(origin: string, style: CardStyle, layout: LhmLayout, history: boolean): void {
    this.stop();
    if (this.origin !== origin) this.secretChanged();
    this.origin = origin;
    this.style = style;
    this.layout = layout;
    this.historyOn = history;
    const run: Run = {
      origin,
      abort: new AbortController(),
      loop: new PollLoop({ cycle: () => this.cycle(run), now: this.now, internalErrors: "message" }),
      output: new CardOutput(this.deps.onCard),
      lastTree: null,
      history: new LhmHistoryLog(),
      lastSuccessAt: Number.NEGATIVE_INFINITY,
      waitingSince: null,
      body: null,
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

  /**
   * Change the colours; the card on screen is republished right away (no request).
   * @param style the new colours
   */
  setStyle(style: CardStyle): void {
    this.style = style;
    const run = this.run;
    if (run?.body) this.publish(run, run.body);
  }

  /**
   * Change the cards on the screen; the card is rebuilt from the last answer and republished
   * right away (no request).
   * @param layout the new cards
   */
  setLayout(layout: LhmLayout): void {
    this.layout = layout;
    this.rebuild();
  }

  /**
   * Turn the history on or off; the card is rebuilt from the last answer and republished right away
   * (no request). Turning it off drops the recorded points, turning it on starts with none.
   * @param history whether the history graphs are recorded and drawn
   */
  setHistory(history: boolean): void {
    if (history === this.historyOn) return;
    this.historyOn = history;
    if (this.run) this.run.history = new LhmHistoryLog();
    this.rebuild();
  }

  /** Rebuild the card on screen from the last answer (the layout or the history changed) and republish it. */
  private rebuild(): void {
    const run = this.run;
    if (!run?.body) return;
    const { body } = run;
    this.publish(
      run,
      body.kind === "status" && run.lastTree ? this.statusOf(run, run.lastTree, body.stale) : body,
    );
  }

  /** Start anew in the log: the login or the server changed, so the next failure is a new one. */
  secretChanged(): void {
    this.outage.reset();
  }

  /** Refresh shortly (after the system resumed from sleep); a waiting run gets the fast pace again. */
  refreshSoon(): void {
    const run = this.run;
    if (!run?.loop.refreshSoon(RESUME_DELAY_MS)) return;
    if (run.waitingSince !== null) run.waitingSince = this.now();
  }

  private publish(run: Run, body: LhmBody): void {
    run.body = body;
    run.output.publish({ style: this.style, layout: this.layout, body });
  }

  private async cycle(run: Run): Promise<void> {
    let login: string | null = null;
    try {
      login = await this.deps.loadLogin();
      if (this.run !== run) return;
      const tree = await new LhmApi(this.deps.fetchFn, run.origin, login, run.abort.signal).read();
      if (this.run !== run) return;
      // Built first: only an answer that makes a card is a success and may be shown again later.
      const fresh = buildLhmStatus(tree, false, this.layout);
      run.lastTree = tree;
      run.lastSuccessAt = this.now();
      run.waitingSince = null;
      run.loop.succeeded();
      this.outage.answered();
      if (this.historyOn) run.history.record(fresh);
      this.publish(run, this.withHistory(run, fresh));
      run.loop.schedule(POLL_INTERVAL_MS);
    } catch (error) {
      if (this.run !== run) return;
      this.handleFailure(run, error, login !== null);
    }
  }

  private handleFailure(run: Run, error: unknown, hadLogin: boolean): void {
    const { kind, report } = run.loop.noteFailure(error);
    if (kind === "auth") {
      this.outage.failed(kind, report, "stopped until a login is saved or the card is loaded again");
      // Retrying with the same login is pointless; saving a login restarts the service.
      this.publish(
        run,
        hadLogin
          ? messageCard(
              "unauthorized",
              "Login rejected",
              "LibreHardwareMonitor refused the user name or password. Save the login again.",
            )
          : messageCard(
              "unauthorized",
              "Login required",
              "The LibreHardwareMonitor web server asks for a login. Enter its user name and password.",
            ),
      );
      this.stop();
      return;
    }

    this.outage.failed(kind, report);
    run.loop.countFailure();

    if (kind === "network" || kind === "server") {
      // Not running (yet), web server off or still starting: wait for it, never give up.
      const now = this.now();
      const waiting = run.origin.startsWith("https:") ? WAITING_PROXY_CARD : WAITING_CARD;
      if (this.showFailure(run, waiting)) run.waitingSince ??= now;
      // The clock was set back: the fast period starts again now instead of lasting until the clock has caught up.
      if (run.waitingSince !== null) run.waitingSince = Math.min(run.waitingSince, now);
      const waited = run.waitingSince === null ? 0 : now - run.waitingSince;
      run.loop.schedule(waited < WAIT_FAST_PERIOD_MS ? WAIT_RETRY_MS : WAIT_SLOW_RETRY_MS);
      return;
    }

    // Something answers, but not like LibreHardwareMonitor (wrong port?): retry with a growing delay.
    this.showFailure(
      run,
      messageCard(
        "internal",
        "Unexpected answer",
        "This address does not answer like LibreHardwareMonitor. Check the host and port.",
      ),
    );
    run.loop.schedule(backoffDelay(RETRY_BASE_MS, RETRY_MAX_MS, run.loop.kindFailures));
  }

  /**
   * Show a failure: the message when there are no recent numbers, else the last numbers
   * (marked stale after a few failures).
   * @param run the run
   * @param message the card for "no recent numbers"
   * @returns true when the message is shown
   */
  private showFailure(run: Run, message: LhmBody): boolean {
    const last = run.lastTree;
    if (last === null || isOlderThan(run.lastSuccessAt, LOST_AFTER_MS, this.now())) {
      this.publish(run, message);
      return true;
    }
    if (run.loop.failures >= STALE_AFTER_FAILURES) this.publish(run, this.statusOf(run, last, true));
    return false;
  }

  /**
   * The card of an earlier answer for the current layout, with the history so far (adds no point).
   * @param run the run
   * @param tree the answer
   * @param stale whether the numbers are outdated
   * @returns the status card
   */
  private statusOf(run: Run, tree: LhmTree, stale: boolean): LhmStatusCard {
    return this.withHistory(run, buildLhmStatus(tree, stale, this.layout));
  }

  /**
   * The card with the history so far (adds no point); without the history it stays as built (no history).
   * @param run the run
   * @param status the card built from an answer
   * @returns the card
   */
  private withHistory(run: Run, status: LhmStatusCard): LhmStatusCard {
    return this.historyOn ? run.history.attach(status, this.layout) : status;
  }
}
