/**
 * Runs the Media player source while its mode is active: one worker thread that listens to the
 * media sessions of Windows (System Media Transport Controls) and a new card whenever what the
 * card shows changed.
 *
 * Resource budget (the app runs permanently):
 *  - Live, no polling: Windows tells the worker about every change. A card is only published when
 *    it differs from the last one in more than the running clock would work out itself
 *    (`sameProgress`), so a player that reports its position every second does not repaint the
 *    display or resend the cover.
 *  - The library has to run in a worker (its calls block the thread they run on). The worker lives
 *    while the mode is shown and for LINGER_MS after it was left: the Content Source Switcher
 *    leaves and re-enters the mode every few minutes (D25), and Windows does not say when a
 *    position was valid, so a worker that was never switched off knows the right place of a
 *    running track, a fresh one has to take what the player reports (D36).
 *  - A worker that dies is started again after 2 s, doubling up to 60 s.
 *  - With the priority option on (`watch`), the worker also runs while the mode is not shown and
 *    the service says when media starts and when it stopped.
 *
 * Logs contain error kinds, types and codes only — never titles, artists, albums or app names.
 */

import { buildPlayerCard, sameProgress, sniffImageType } from "../model";
import { messageCard } from "../../../sourcekit/messageCard";
import type { MediaplayerCard, PlayerCard } from "../model";
import { SessionBook } from "./sessionBook";
import { errorName, parseWireMessage } from "./wire";
import { errorCode } from "../../../core/security";
import { OutageLog } from "../../../sourcekit/host/polling/outageLog";
import type { SourceLog } from "../../../sourcekit/host/polling/outageLog";

/** How long the worker stays after the mode was left (see the module comment). */
export const LINGER_MS = 600_000;
/** First restart delay of a worker that died; doubles with every failure. */
export const RETRY_BASE_MS = 2000;
/** Upper bound of the restart delay. */
export const RETRY_MAX_MS = 60_000;
/** How long a worker has to live before the failures before it are forgotten. */
export const HEALTHY_AFTER_MS = 60_000;
/** Failures in a row before the card says that the media controls do not answer. */
export const UNRESPONSIVE_AFTER_FAILURES = 2;
/** Delay of the restart after the system resumed from sleep. */
export const RESUME_DELAY_MS = 2000;

/** The part of a worker thread the service uses (`worker_threads.Worker` satisfies it). */
export interface WorkerLike {
  on(event: "message", listener: (value: unknown) => void): unknown;
  on(event: "error", listener: (error: unknown) => void): unknown;
  on(event: "exit", listener: (code: number) => void): unknown;
  terminate(): unknown;
}

/** What the service needs from its environment. */
export interface MediaplayerServiceDeps {
  /** Starts the worker that reports the media sessions. */
  readonly createWorker: () => WorkerLike;
  /** `process.platform`: the media sessions exist on Windows only. */
  readonly platform: string;
  /** Called with every card that differs from the previous one. */
  readonly onCard: (card: MediaplayerCard) => void;
  /** Called when media starts playing (true) or has stopped (false). */
  readonly onPlaying: (playing: boolean) => void;
  readonly log: SourceLog;
  /** Clock (injectable for tests). */
  readonly now?: () => number;
}

const UNSUPPORTED_CARD = messageCard(
  "unsupported",
  "Media controls not available",
  "Windows 10 (version 1809) or newer is needed.",
);
const IDLE_CARD = messageCard(
  "idle",
  "Nothing playing",
  "Start music or a video, for example in Spotify or a browser.",
);
const UNRESPONSIVE_CARD = messageCard(
  "unresponsive",
  "Media controls are not responding",
  "Retrying automatically.",
);

/** The service (one worker at a time). */
export class MediaplayerService {
  private readonly deps: MediaplayerServiceDeps;
  private readonly now: () => number;
  private readonly book = new SessionBook();
  private worker: WorkerLike | null = null;
  /** Counts the workers, so the events of one that was replaced are ignored. */
  private generation = 0;
  /** The mode is shown (false while the worker lingers). */
  private active = false;
  /** The priority option is on: report whether media plays, also while the mode is not shown. */
  private watching = false;
  /** What onPlaying said last; null before the first report after `watch(true)`. */
  private reportedPlaying: boolean | null = null;
  private fatal = false;
  private failures = 0;
  private readonly outage: OutageLog;
  private lastJson: string | null = null;
  private lastPlayer: PlayerCard | null = null;
  /** The cover that was encoded last, with its data URL (see coverDataUrl). */
  private encodedCover: { readonly bytes: Uint8Array; readonly dataUrl: string } | null = null;
  private lingerTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  /** Runs from the first message of a worker that follows a failure. */
  private healthyTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * @param deps the environment (worker, platform, card sink, logger)
   */
  constructor(deps: MediaplayerServiceDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
    this.outage = new OutageLog(deps.log, "Media player worker", this.now);
  }

  /**
   * Show the mode: start the worker (unless it lingers from the last visit) and publish the card
   * as soon as there is one (at once when the worker is still running).
   */
  start(): void {
    this.active = true;
    this.clearTimer("linger");
    this.lastJson = null;
    this.lastPlayer = null;
    if (this.deps.platform !== "win32" || this.fatal) {
      this.publish(UNSUPPORTED_CARD);
      return;
    }
    if (this.worker === null && this.retryTimer === null) this.launch();
    if (this.book.known) this.update();
    else if (this.failures >= UNRESPONSIVE_AFTER_FAILURES) this.publish(UNRESPONSIVE_CARD);
  }

  /** Leave the mode: stop publishing and end the worker after LINGER_MS (see the module comment). */
  stop(): void {
    this.active = false;
    this.clearTimer("linger");
    // A watching service keeps its worker: it is the only way to notice that media starts.
    if (this.watching || (this.worker === null && this.retryTimer === null)) return;
    this.lingerTimer = setTimeout(() => {
      this.lingerTimer = null;
      this.shutdown();
    }, LINGER_MS);
  }

  /**
   * Turn the playback report on or off (the Media Player priority option). Turning it on starts the
   * worker when needed and reports the current state at once; turning it off lets the worker end
   * like after leaving the mode, unless the mode is shown.
   * @param enabled whether the playback report is wanted
   */
  watch(enabled: boolean): void {
    this.watching = enabled;
    this.reportedPlaying = null;
    if (!enabled) {
      if (!this.active) this.stop();
      return;
    }
    this.clearTimer("linger");
    if (this.deps.platform !== "win32" || this.fatal) {
      this.settlePlaying(false);
      return;
    }
    if (this.worker === null && this.retryTimer === null) this.launch();
    this.settlePlaying(this.book.playing);
  }

  /** Start the worker again shortly (after the system resumed from sleep). */
  refreshSoon(): void {
    if (this.worker === null && this.retryTimer === null) return;
    this.shutdown();
    this.scheduleLaunch(RESUME_DELAY_MS);
  }

  /** End the worker and everything that waits for it (the book is kept). */
  private shutdown(): void {
    this.clearTimer("retry");
    this.clearHealthyTimer();
    const worker = this.worker;
    this.worker = null;
    this.generation += 1;
    // Ending the thread is enough: the native library cleans up with it.
    if (worker) void worker.terminate();
  }

  private clearTimer(which: "linger" | "retry"): void {
    const timer = which === "linger" ? this.lingerTimer : this.retryTimer;
    if (timer) clearTimeout(timer);
    if (which === "linger") this.lingerTimer = null;
    else this.retryTimer = null;
  }

  private clearHealthyTimer(): void {
    if (this.healthyTimer) clearTimeout(this.healthyTimer);
    this.healthyTimer = null;
  }

  /**
   * Tell the listener whether media plays (only while `watch` is on), when that changed. The first
   * call after `watch(true)` always reports, so the listener learns the current state.
   * @param playing whether a session plays now
   */
  private settlePlaying(playing: boolean): void {
    if (this.watching && this.reportedPlaying !== playing) this.reportPlaying(playing);
  }

  private reportPlaying(playing: boolean): void {
    this.reportedPlaying = playing;
    this.deps.onPlaying(playing);
  }

  private scheduleLaunch(delayMs: number): void {
    this.clearTimer("retry");
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.launch();
    }, delayMs);
  }

  private launch(): void {
    const id = ++this.generation;
    let worker: WorkerLike;
    try {
      worker = this.deps.createWorker();
    } catch (error) {
      this.handleEnd(id, "start", `start ${errorName(error)} ${errorCode(error)}`);
      return;
    }
    this.worker = worker;
    worker.on("message", (value) => this.handleMessage(id, value));
    worker.on("error", (error) =>
      this.handleEnd(id, "error", `error ${errorName(error)} ${errorCode(error)}`),
    );
    worker.on("exit", (code) => this.handleEnd(id, "exit", `exit code ${code}`));
  }

  private handleMessage(id: number, value: unknown): void {
    if (id !== this.generation) return;
    const message = parseWireMessage(value);
    if (message === null) return;
    if (message.type === "fatal") {
      this.fatal = true;
      this.deps.log.warn(
        `Media player: the Windows media controls could not be started (${message.name} ${message.code}); not tried again until the app restarts.`,
      );
      this.shutdown();
      this.settlePlaying(false);
      if (this.active) this.publish(UNSUPPORTED_CARD);
      return;
    }
    if (this.failures > 0) this.healthyTimer ??= setTimeout(() => this.recovered(), HEALTHY_AFTER_MS);
    this.book.apply(message, this.now());
    this.settlePlaying(this.book.playing);
    if (this.active) this.update();
  }

  /** The worker lives long enough: one that dies right after its first message is no recovery. */
  private recovered(): void {
    this.healthyTimer = null;
    this.failures = 0;
    this.outage.answered();
  }

  /**
   * The worker ended or could not be started.
   * @param id the worker's number (an older worker is ignored)
   * @param kind how it ended; logged when it differs from the last time
   * @param report the text for the log (type and code of the error, never its message)
   */
  private handleEnd(id: number, kind: string, report: string): void {
    if (id !== this.generation) return;
    // A worker that fails emits "error" and then "exit": one failure, counted once.
    this.generation += 1;
    this.worker = null;
    this.failures += 1;
    this.clearHealthyTimer();
    this.outage.failed(kind, report);
    // Nobody knows what plays while the media controls do not answer: treat it as stopped.
    if (this.failures >= UNRESPONSIVE_AFTER_FAILURES) this.settlePlaying(false);
    if (this.active && this.failures >= UNRESPONSIVE_AFTER_FAILURES) this.publish(UNRESPONSIVE_CARD);
    this.scheduleLaunch(Math.min(RETRY_BASE_MS * 2 ** (this.failures - 1), RETRY_MAX_MS));
  }

  /** Build the card from what the book knows and publish it when it changed. */
  private update(): void {
    const selection = this.book.select();
    if (selection === null) {
      this.lastPlayer = null;
      this.publish(IDLE_CARD);
      return;
    }
    const { session, cover } = selection;
    const card = buildPlayerCard(session, this.coverDataUrl(cover));
    if (this.lastPlayer !== null && sameProgress(this.lastPlayer, card)) return;
    this.lastPlayer = card;
    this.publish(card);
  }

  /**
   * The cover as a data URL. A player that reports its position every second makes update() run
   * every second, so the encoding is kept for as long as the book hands out the same cover.
   * @param cover the cover image file, null for none
   * @returns the data URL, "" for no cover or one that is no image
   */
  private coverDataUrl(cover: Uint8Array | null): string {
    if (cover === null) return "";
    if (this.encodedCover?.bytes !== cover) {
      const type = sniffImageType(cover);
      this.encodedCover = {
        bytes: cover,
        dataUrl: type === null ? "" : `data:${type};base64,${Buffer.from(cover).toString("base64")}`,
      };
    }
    return this.encodedCover.dataUrl;
  }

  private publish(card: MediaplayerCard): void {
    const json = JSON.stringify(card);
    if (json === this.lastJson) return;
    this.lastJson = json;
    this.deps.onCard(card);
  }
}
