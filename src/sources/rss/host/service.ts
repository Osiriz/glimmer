/**
 * Polls the feeds of the RSS content mode and publishes a new card whenever the merged list
 * of the newest entries changed.
 *
 * Resource budget (the app runs permanently):
 *  - Nothing runs while the mode is inactive (stop() cancels every timer and in-flight request).
 *  - Every feed has its own timer and is asked once every 5 minutes (RSS_POLL_INTERVAL_MS):
 *    one small request per feed and cycle.
 *  - The first card waits until every feed answered (or failed) once, so a start paints the
 *    screen once instead of once per feed; later refreshes publish at once when the list changed.
 *  - Unchanged cards are not published, so the display is not touched.
 *  - The last good answer of every feed survives stop()/start() (the Content Source Switcher
 *    leaves and re-enters the mode every few minutes, D25): a feed asked less than 5 minutes ago
 *    is not asked again and shows at once.
 *  - A failing feed keeps its last entries; the retry backs off up to the poll interval (an HTTP
 *    429 waits much longer). When every feed with data is failing the card is marked stale; only
 *    feeds that never answered are replaced by a message.
 *
 * Logs contain error kinds, HTTP statuses, cause codes and the position of the feed in the list only —
 * never an address, a feed name or an entry.
 */

import { buildRssBody, feedLabel, RSS_DEFAULT_PAGE_SECONDS, RSS_DEFAULT_STYLE } from "../model";
import { messageCard } from "../../../sourcekit/messageCard";
import type { RssBody, RssCard, RssFeedSnapshot, RssPageSeconds } from "../model";
import type { CardStyle } from "../../../shared/appearance/cardStyle";
import type { ParsedFeed } from "../feed";
import { RSS_POLL_INTERVAL_MS } from "../intervals";
import type { FetchLike } from "../../../core/http";
import { CardOutput } from "../../../sourcekit/host/polling/cardOutput";
import { backoffDelay, PollLoop } from "../../../sourcekit/host/polling/pollLoop";
import type { PollState } from "../../../sourcekit/host/polling/pollLoop";
import { fetchFeed } from "./api";
import { OutageLog } from "../../../sourcekit/host/polling/outageLog";
import type { SourceLog } from "../../../sourcekit/host/polling/outageLog";

/** Interval between two successful refreshes of a feed. */
export const POLL_INTERVAL_MS = RSS_POLL_INTERVAL_MS;
/** First retry delay after a failure; doubles with every further failure of the same kind. */
export const RETRY_BASE_MS = 30_000;
/** Retry delay after HTTP 429 (the server asks for fewer requests). */
export const RATE_LIMIT_DELAY_MS = 900_000;
/** Consecutive failures before a feed counts as failing (the card is marked stale when all do). */
export const STALE_AFTER_FAILURES = 2;
/** Delay of the refresh after the system resumed from sleep. */
export const RESUME_DELAY_MS = 5000;

/** What the service needs from its environment. */
export interface RssServiceDeps {
  readonly fetchFn: FetchLike;
  /** Called with every card that differs from the previous one. */
  readonly onCard: (card: RssCard) => void;
  readonly log: SourceLog;
  /** Clock (injectable for tests). */
  readonly now?: () => number;
}

/** What survives stop()/start() for a feed address. */
interface Memo {
  readonly feed: ParsedFeed;
  readonly poll: PollState;
}

interface FeedState {
  readonly url: string;
  readonly loop: PollLoop;
  readonly outage: OutageLog;
  /** The last good answer. */
  feed: ParsedFeed | null;
  /** Whether the feed answered or failed once in this run (the first card waits for all). */
  settled: boolean;
}

interface Run {
  readonly abort: AbortController;
  readonly feeds: FeedState[];
  readonly output: CardOutput<RssCard>;
  /** The content of the last published card (republished with a new style). */
  body: RssBody | null;
}

/** The polling service (one run at a time). */
export class RssService {
  private readonly deps: RssServiceDeps;
  private readonly now: () => number;
  private run: Run | null = null;
  private memo = new Map<string, Memo>();
  /** What the log said about every feed of the list, in its order. */
  private outages: readonly { readonly url: string; readonly outage: OutageLog }[] = [];
  private style: CardStyle = RSS_DEFAULT_STYLE;
  private pageSeconds: RssPageSeconds = RSS_DEFAULT_PAGE_SECONDS;

  /**
   * @param deps the environment (network, card sink, logger)
   */
  constructor(deps: RssServiceDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
  }

  /**
   * Start (or restart) polling; the first card arrives asynchronously through onCard (at once
   * when every feed is still inside its poll interval).
   * @param urls the normalized feed addresses (unique, at least one)
   * @param style the colours of the card
   * @param pageSeconds how long a page of entries stays on the screen
   */
  start(urls: readonly string[], style: CardStyle, pageSeconds: RssPageSeconds): void {
    this.stop();
    this.style = style;
    this.pageSeconds = pageSeconds;
    // Only the feeds of this list stay remembered.
    const kept = new Map<string, Memo>();
    for (const url of urls) {
      const remembered = this.memo.get(url);
      if (remembered) kept.set(url, remembered);
    }
    this.memo = kept;
    // The log names a feed by its position, so one that moved in the list starts anew.
    const known = this.outages;
    this.outages = urls.map((url, index) => {
      const before = known[index];
      if (before?.url === url) return before;
      return { url, outage: new OutageLog(this.deps.log, `RSS feed ${index + 1}`, this.now) };
    });
    const run: Run = {
      abort: new AbortController(),
      feeds: [],
      output: new CardOutput(this.deps.onCard),
      body: null,
    };
    this.run = run;
    for (const { url, outage } of this.outages) run.feeds.push(this.startFeed(run, url, outage));
    // Every feed is still fresh: no request is due, so no answer will trigger the first card.
    this.publish(run);
  }

  /** Stop polling and cancel the in-flight requests (the last good answers are remembered). */
  stop(): void {
    const run = this.run;
    if (!run) return;
    this.run = null;
    run.abort.abort();
    for (const feed of run.feeds) {
      feed.loop.stop();
      if (feed.feed) {
        this.memo.set(feed.url, { feed: feed.feed, poll: feed.loop.snapshot() });
      } else {
        this.memo.delete(feed.url);
      }
    }
  }

  /**
   * Change the colours; the card on screen is republished right away (no request).
   * @param style the new colours
   */
  setStyle(style: CardStyle): void {
    this.style = style;
    const run = this.run;
    if (run?.body) this.publishBody(run, run.body);
  }

  /**
   * Change how long a page stays on the screen; the card is republished right away (no request).
   * @param pageSeconds the new time per page
   */
  setPageSeconds(pageSeconds: RssPageSeconds): void {
    this.pageSeconds = pageSeconds;
    const run = this.run;
    if (run?.body) this.publishBody(run, run.body);
  }

  /** Refresh shortly (after the system resumed from sleep), without cutting a running backoff short. */
  refreshSoon(): void {
    for (const feed of this.run?.feeds ?? []) feed.loop.refreshSoon(RESUME_DELAY_MS);
  }

  /**
   * Start asking a feed: at once, or when its remembered answer has expired.
   * @param run the run
   * @param url the feed address
   * @param outage what the log said about the feed
   * @returns the state of the feed; settled (no request due) when the remembered answer is still fresh
   */
  private startFeed(run: Run, url: string, outage: OutageLog): FeedState {
    const memo = this.memo.get(url);
    const fresh = memo !== undefined && memo.poll.nextPollAt > this.now();
    const feed: FeedState = {
      url,
      loop: new PollLoop({ cycle: () => this.cycle(run, feed), now: this.now, internalErrors: "name" }),
      outage,
      // Even an expired answer is kept, so a failing first request degrades to "old entries" instead of nothing.
      feed: memo?.feed ?? null,
      settled: fresh,
    };
    if (fresh) feed.loop.resume(memo.poll);
    else feed.loop.schedule(0);
    return feed;
  }

  private async cycle(run: Run, feed: FeedState): Promise<void> {
    try {
      const parsed = await fetchFeed(this.deps.fetchFn, feed.url, run.abort.signal);
      if (this.run !== run) return;
      feed.feed = parsed;
      feed.loop.succeeded();
      feed.outage.answered();
      feed.loop.schedule(POLL_INTERVAL_MS);
    } catch (error) {
      if (this.run !== run) return;
      this.handleFailure(feed, error);
    }
    feed.settled = true;
    this.publish(run);
  }

  private handleFailure(feed: FeedState, error: unknown): void {
    const { kind, report } = feed.loop.noteFailure(error);
    feed.outage.failed(kind, report);
    feed.loop.countFailure();
    feed.loop.backOff(
      kind === "rate"
        ? RATE_LIMIT_DELAY_MS
        : backoffDelay(RETRY_BASE_MS, POLL_INTERVAL_MS, feed.loop.kindFailures),
    );
  }

  /**
   * Publish the card for the current state of the feeds, once every feed has settled.
   * @param run the run
   */
  private publish(run: Run): void {
    if (run.feeds.some((feed) => !feed.settled)) return;
    const snapshots: RssFeedSnapshot[] = run.feeds.flatMap((feed) =>
      feed.feed
        ? [
            {
              name: feed.feed.title || feedLabel(feed.url),
              entries: feed.feed.entries,
              failing: feed.loop.failures >= STALE_AFTER_FAILURES,
            },
          ]
        : [],
    );
    this.publishBody(run, buildRssBody(snapshots, this.now()) ?? this.messageFor(run, snapshots.length > 0));
  }

  private publishBody(run: Run, body: RssBody): void {
    run.body = body;
    run.output.publish({ style: this.style, pageSeconds: this.pageSeconds, body });
  }

  /**
   * The message for a screen without entries.
   * @param run the run
   * @param answered whether a feed answered (it just has no entries)
   * @returns the message card
   */
  private messageFor(run: Run, answered: boolean): RssBody {
    if (answered) return messageCard("not-found", "No entries yet", "The feeds do not contain any entries.");
    switch (run.feeds.find((feed) => feed.loop.lastErrorKind !== null)?.loop.lastErrorKind) {
      case "network":
        return messageCard("offline", "No connection", "Check the network. Retrying automatically.");
      case "rate":
        return messageCard(
          "rate-limited",
          "Too many requests",
          "A feed server is throttling the queries. Retrying in a few minutes.",
        );
      case "shape":
      case "too-large":
      case "internal":
        return messageCard("internal", "Unexpected answer", "A feed address no longer answers with a feed.");
      default:
        return messageCard("unresponsive", "Feeds are not responding", "Retrying automatically.");
    }
  }
}
