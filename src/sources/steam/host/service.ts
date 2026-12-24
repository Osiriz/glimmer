/**
 * Polls the Steam Web API for the card data while the Steam content mode is
 * active and publishes a new card whenever it changed.
 *
 * Resource budget (the app runs permanently):
 *  - Nothing runs while the mode is inactive (stop() cancels the timer and
 *    any in-flight request).
 *  - "Fast" data (own state + all friends' states) is ceil((1 + friends) / 100)
 *    summaries requests per cycle (100 profiles per call, one request for up
 *    to 99 friends), every 2 minutes.
 *  - "Slow" data (level/XP, games, recent playtime, friend list) refreshes
 *    every 10 minutes, in parallel.
 *  - Avatars/covers are downloaded once and cached; unchanged cards are not
 *    published, so the display is not touched.
 *  - The last good card and the slow data survive stop()/start() for the same user (the Content
 *    Source Switcher leaves and re-enters the mode every few minutes): a restart inside the fast
 *    interval shows the card at once and sends no request, a later one only repeats the cheap
 *    request while the slow data is still inside its interval. forget() drops it.
 *  - Failures back off exponentially (30 s … 10 min). A missing or rejected
 *    key is re-checked slowly (30 s / 10 min) so a fixed key is picked up even
 *    without a restart, without hammering Steam.
 *
 * Logs contain error kinds, HTTP statuses and cause codes only — never URLs, keys, names.
 */

import { buildProfileCard, MAX_FRIENDS_SHOWN, pickFavorite, selectFriends } from "../model";
import { messageCard } from "../../../sourcekit/messageCard";
import type { BadgesResponse, Game, SteamCard } from "../model";
import { STEAM_FAST_INTERVAL_MS, STEAM_SLOW_INTERVAL_MS } from "../intervals";
import { isOlderThan } from "../../../shared/content/wallClock";
import { SteamApi } from "./api";
import type { FetchLike } from "./api";
import { CardOutput } from "../../../sourcekit/host/polling/cardOutput";
import { backoffDelay, PollLoop } from "../../../sourcekit/host/polling/pollLoop";
import type { PollState } from "../../../sourcekit/host/polling/pollLoop";
import { ImageCache } from "../../../sourcekit/host/imageCache";
import { coverUrl, isAllowedImageUrl } from "./images";
import { OutageLog } from "../../../sourcekit/host/polling/outageLog";
import type { SourceLog } from "../../../sourcekit/host/polling/outageLog";

/** Interval of the cheap request (own + friends' states). */
export const FAST_INTERVAL_MS = STEAM_FAST_INTERVAL_MS;
/** Interval of the full refresh (level, games, friend list). */
export const SLOW_INTERVAL_MS = STEAM_SLOW_INTERVAL_MS;
const RETRY_BASE_MS = 30_000;
const RETRY_MAX_MS = 600_000;
const RATE_LIMIT_MIN_DELAY_MS = 300_000;
/** Consecutive failures before an existing card is replaced by a message. */
const STALE_AFTER_FAILURES = 3;
const RESUME_DELAY_MS = 5000;
/** Images kept: the friends' avatars, the own one and the cover, with room for friends that change. */
const IMAGE_CACHE_ENTRIES = 64;
/** Re-check interval while no API key is stored (local read, no network). */
const NO_KEY_RETRY_MS = 30_000;

/** What the service needs from its environment. */
export interface SteamServiceDeps {
  /** Reads the stored API key (null when none). */
  readonly loadKey: () => Promise<string | null>;
  readonly fetchFn: FetchLike;
  /** Called with every card that differs from the previous one. */
  readonly onCard: (card: SteamCard) => void;
  readonly log: SourceLog;
  /** Clock (injectable for tests). */
  readonly now?: () => number;
}

interface SlowData {
  readonly badges: BadgesResponse;
  readonly owned: Game[];
  readonly recent: Game[];
  readonly friendIds: string[] | null;
  readonly loadedAt: number;
}

/** What survives stop()/start() for the same user: the last good card and its data. */
interface Memo {
  readonly steamId: string;
  readonly card: SteamCard;
  readonly slow: SlowData;
  readonly poll: PollState;
}

interface Run {
  readonly steamId: string;
  readonly abort: AbortController;
  readonly loop: PollLoop;
  readonly output: CardOutput<SteamCard>;
  slow: SlowData | null;
  /** The last profile card built from a successful cycle (null before the first one). */
  card: SteamCard | null;
}

/** The polling service (one run at a time). */
export class SteamService {
  private readonly deps: SteamServiceDeps;
  private readonly images: ImageCache;
  private readonly now: () => number;
  private readonly outage: OutageLog;
  private run: Run | null = null;
  /** The user of the last start: another one gets nothing of the one before. */
  private steamId: string | null = null;
  private memo: Memo | null = null;

  /**
   * @param deps the environment (key, network, card sink, logger)
   */
  constructor(deps: SteamServiceDeps) {
    this.deps = deps;
    this.images = new ImageCache(deps.fetchFn, isAllowedImageUrl, IMAGE_CACHE_ENTRIES);
    this.now = deps.now ?? Date.now;
    this.outage = new OutageLog(deps.log, "Steam", this.now);
  }

  /**
   * Start (or restart) polling for a user; the first card arrives asynchronously through onCard (at once
   * when the card of this user is still inside the fast interval).
   * @param steamId the SteamID64 to show
   */
  start(steamId: string): void {
    this.stop();
    if (this.steamId !== steamId) this.forget();
    this.steamId = steamId;
    const memo = this.memo;
    const run: Run = {
      steamId,
      abort: new AbortController(),
      // The key travels in the address of the requests, so the log gets no text of an unexpected error.
      loop: new PollLoop({ cycle: () => this.cycle(run), now: this.now, internalErrors: "name" }),
      output: new CardOutput(this.deps.onCard),
      // Slow data inside its own interval is reused by the first cycle (saves four requests).
      slow: memo?.slow ?? null,
      card: null,
    };
    this.run = run;
    if (memo && memo.poll.nextPollAt > this.now()) {
      run.card = memo.card;
      run.output.publish(memo.card);
      run.loop.resume(memo.poll);
    } else {
      run.loop.schedule(0);
    }
  }

  /** Stop polling and cancel in-flight requests (the last good card is remembered). */
  stop(): void {
    const run = this.run;
    if (!run) return;
    this.run = null;
    run.loop.stop();
    run.abort.abort();
    // Only a healthy run is remembered: after failures the next start asks Steam again.
    this.memo =
      run.card && run.slow && run.loop.failures === 0
        ? {
            steamId: run.steamId,
            card: run.card,
            slow: run.slow,
            poll: run.loop.snapshot(),
          }
        : null;
    // The remembered card already holds its images, so the bounded cache stays only together with it.
    if (!this.memo) this.images.clear();
  }

  /** Drop the remembered card, the cached images and what the log said (the user or the key changed). */
  forget(): void {
    this.outage.reset();
    this.memo = null;
    this.images.clear();
  }

  /** Start anew in the log: another key was saved, so the next failure is a new one. */
  secretChanged(): void {
    this.outage.reset();
  }

  /** Refresh shortly (after the system resumed from sleep), but never inside a running failure backoff
   *  (a rate-limit pause must survive a wake-up). */
  refreshSoon(): void {
    this.run?.loop.refreshSoon(RESUME_DELAY_MS);
  }

  private async loadSlow(api: SteamApi, steamId: string): Promise<SlowData> {
    const [badges, owned, recent, friendIds] = await Promise.all([
      api.badges(steamId),
      api.ownedGames(steamId),
      api.recentGames(steamId),
      api.friendIds(steamId),
    ]);
    return { badges, owned, recent, friendIds, loadedAt: this.now() };
  }

  private async cycle(run: Run): Promise<void> {
    try {
      const key = await this.deps.loadKey();
      if (this.run !== run) return;
      if (!key) {
        run.card = null;
        run.output.publish(
          messageCard("no-credential", "No API key", "Please enter a Web API key under Content → Steam."),
        );
        run.loop.schedule(NO_KEY_RETRY_MS);
        return;
      }
      const api = new SteamApi(this.deps.fetchFn, key, run.abort.signal);

      if (!run.slow || isOlderThan(run.slow.loadedAt, SLOW_INTERVAL_MS, this.now())) {
        const slow = await this.loadSlow(api, run.steamId);
        if (this.run !== run) return;
        run.slow = slow;
      }
      const slow = run.slow;

      const players = await api.players([run.steamId, ...(slow.friendIds ?? [])]);
      if (this.run !== run) return;
      const self = players.find((p) => p.steamid === run.steamId);
      if (!self) {
        this.outage.failed("not-found", "not-found: Steam knows no such user");
        run.card = null;
        run.output.publish(
          messageCard("not-found", "SteamID not found", "Please check the SteamID64 under Content → Steam."),
        );
        // Steam may return an empty list transiently: keep polling normally.
        run.loop.schedule(FAST_INTERVAL_MS);
        return;
      }

      const { online, shown } = selectFriends(
        players.filter((p) => p.steamid !== run.steamId),
        MAX_FRIENDS_SHOWN,
      );
      const favorite = pickFavorite(slow.owned);
      const signal = run.abort.signal;
      const [avatar, cover, friendAvatars] = await Promise.all([
        this.images.get(self.avatarfull, signal),
        favorite ? this.images.get(coverUrl(favorite.appid), signal) : Promise.resolve(""),
        Promise.all(shown.map((p) => this.images.get(p.avatarmedium, signal))),
      ]);
      if (this.run !== run) return;

      const card = buildProfileCard({
        self,
        badges: slow.badges,
        owned: slow.owned,
        recent: slow.recent,
        friendsTotal: slow.friendIds?.length ?? 0,
        friendsOnline: online,
        friends: shown.map((player, i) => ({ player, avatar: friendAvatars[i]! })),
        avatar,
        cover,
      });
      run.card = card;
      run.output.publish(card);
      run.loop.succeeded();
      this.outage.answered();
      run.loop.schedule(FAST_INTERVAL_MS);
    } catch (error) {
      if (this.run !== run) return;
      this.handleFailure(run, error);
    }
  }

  private handleFailure(run: Run, error: unknown): void {
    const { kind, report } = run.loop.noteFailure(error);
    this.outage.failed(kind, report);

    if (kind === "auth") {
      run.card = null;
      // The user has to fix the key, but a 401/403 can also be transient:
      // re-check at the slowest rate (a new key restarts the run anyway).
      run.output.publish(
        messageCard(
          "unauthorized",
          "API key invalid",
          "Steam rejected the key. Please check it under Content → Steam.",
        ),
      );
      run.loop.backOff(RETRY_MAX_MS);
      return;
    }

    run.loop.countFailure();
    if (run.output.empty || run.loop.failures >= STALE_AFTER_FAILURES) {
      run.output.publish(
        messageCard(
          kind === "network" ? "offline" : "unresponsive",
          kind === "network" ? "No connection to Steam" : "Steam is not responding",
          "Retrying automatically.",
        ),
      );
    }
    let delay = backoffDelay(RETRY_BASE_MS, RETRY_MAX_MS, run.loop.failures);
    if (kind === "rate") delay = Math.max(delay, RATE_LIMIT_MIN_DELAY_MS);
    run.loop.backOff(delay);
  }
}
