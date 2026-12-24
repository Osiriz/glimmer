/**
 * RSS content source: the input rules for the feed list, the answer of the feed check and the
 * card the template renders (the newest entries of all feeds, merged).
 *
 * Everything here is free of Electron/DOM/network access so it is unit-tested in Node and
 * shared by the main process (builds the card), the renderer (form) and the template page
 * (renders it, type-only).
 *
 * The colours use the same slider and theme model as the LibreHardwareMonitor card
 * (`CardStyle`, `cardPalette`): one look, two sources.
 */

import * as z from "zod";
import { CardStyleSchema } from "../../shared/appearance/cardStyle";
import type { CardStyle } from "../../shared/appearance/cardStyle";
import type { FeedEntry } from "./feed";
import { RSS_MAX_PAGES, RSS_MAX_PER_PAGE } from "./view";
import { MessageCardSchema } from "../../sourcekit/messageCard";

/** The most feeds in the list. */
export const RSS_MAX_FEEDS = 8;
/** Longest feed address. */
export const RSS_URL_MAX_LENGTH = 2048;
/** Entries in a card: all pages of the biggest display together (a smaller one shows the newest of them). */
export const RSS_MAX_ENTRIES = RSS_MAX_PER_PAGE * RSS_MAX_PAGES;
/** Entries of one feed that take part in the merge (one feed alone can fill every page). */
export const RSS_PER_FEED_ENTRIES = RSS_MAX_ENTRIES;
/** Selectable seconds a page stays on the screen (the first is the default). */
export const RSS_PAGE_SECONDS = [30, 60, 100] as const;
export const RssPageSecondsSchema = z.union([z.literal(30), z.literal(60), z.literal(100)]);
export type RssPageSeconds = z.infer<typeof RssPageSecondsSchema>;
export const RSS_DEFAULT_PAGE_SECONDS: RssPageSeconds = 30;
/** Longest feed name on an entry. */
export const RSS_FEED_NAME_MAX_LENGTH = 80;
/** Slider position of the default accent (RSS orange, about 30°). */
export const RSS_DEFAULT_HUE = 21;
/** Slider position of the default secondary accent (cyan, the app's distance of 129 steps from the primary). */
export const RSS_DEFAULT_HUE2 = 150;
/** The default look: RSS orange and cyan on dark surfaces. */
export const RSS_DEFAULT_STYLE: CardStyle = {
  hue: RSS_DEFAULT_HUE,
  hue2: RSS_DEFAULT_HUE2,
  theme: "dark",
};

/**
 * The address of a feed in its canonical form.
 * @param text the address as typed
 * @returns the normalized address, or null when it is not an http(s) address without credentials
 *   or is too long
 */
export function normalizeFeedUrl(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed === "" || trimmed.length > RSS_URL_MAX_LENGTH || /\s/.test(trimmed)) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.hostname === "") return null;
  if (url.username !== "" || url.password !== "") return null;
  // The fragment never reaches the server.
  url.hash = "";
  const href = url.href;
  return href.length > RSS_URL_MAX_LENGTH ? null : href;
}

/**
 * The feed list: unique, usable addresses in the order the user added them (anything else from a
 * tampered or damaged payload is dropped).
 */
export const RssFeedsSchema = z
  .array(z.string().max(RSS_URL_MAX_LENGTH))
  .max(RSS_MAX_FEEDS)
  .transform((list) => {
    const urls = list.flatMap((text) => {
      const url = normalizeFeedUrl(text);
      return url === null ? [] : [url];
    });
    return [...new Set(urls)];
  });
export type RssFeeds = z.infer<typeof RssFeedsSchema>;

/**
 * A short name for a feed address, for the list in the settings.
 * @param url the normalized address
 * @returns host and path without scheme, "www." and a trailing slash
 */
export function feedLabel(url: string): string {
  try {
    const { host, pathname, search } = new URL(url);
    return `${host.replace(/^www\./, "")}${pathname === "/" ? "" : pathname}${search}`.replace(/\/$/, "");
  } catch {
    return url;
  }
}

/** Why a feed address was not accepted. A stable code; the renderer words it. */
export const RSS_REJECT_REASONS = [
  "invalid-url",
  "unreachable",
  "http-error",
  "too-large",
  "not-feed",
] as const;
export type RssRejectReason = (typeof RSS_REJECT_REASONS)[number];

/** The answer of the feed check: the feed's title and entry count, or the reason it was refused. */
export const RssCheckSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), title: z.string().max(300), entries: z.number().int().min(0) }),
  z.object({ ok: z.literal(false), reason: z.enum(RSS_REJECT_REASONS) }),
]);
export type RssCheck = z.infer<typeof RssCheckSchema>;

/** One entry on the card. */
export const RssEntrySchema = z.object({
  /** The name of the feed it comes from. */
  feed: z.string().max(RSS_FEED_NAME_MAX_LENGTH),
  title: z.string().max(300),
  text: z.string().max(400),
  /** Publication time in milliseconds since the epoch (null: the feed gave none). */
  published: z.number().int().nullable(),
});
export type RssEntry = z.infer<typeof RssEntrySchema>;

/** The newest entries of all feeds. */
export const RssListBodySchema = z.object({
  kind: z.literal("feed"),
  /** How many feeds contribute. */
  feeds: z.number().int().min(1).max(RSS_MAX_FEEDS),
  entries: z.array(RssEntrySchema).min(1).max(RSS_MAX_ENTRIES),
  /** Every feed failed its latest refresh: the entries are the last ones that arrived. */
  stale: z.boolean(),
});
export type RssListBody = z.infer<typeof RssListBodySchema>;

/** What the card shows: the entries, or a status/error message. */
export const RssBodySchema = z.discriminatedUnion("kind", [RssListBodySchema, MessageCardSchema]);
export type RssBody = z.infer<typeof RssBodySchema>;

/** Everything the template needs: the colours, how long a page stays and the content. */
export const RssCardSchema = z.object({
  style: CardStyleSchema,
  pageSeconds: RssPageSecondsSchema,
  body: RssBodySchema,
});
export type RssCard = z.infer<typeof RssCardSchema>;

/** What the card builder needs to know about one feed. */
export interface RssFeedSnapshot {
  /** The feed's own title, or a name made from its address. */
  readonly name: string;
  /** The entries of the last successful refresh. */
  readonly entries: readonly FeedEntry[];
  /** The latest refresh failed repeatedly. */
  readonly failing: boolean;
}

/**
 * Merge the feeds into one list, newest first.
 *
 * An entry without a readable date sorts after the dated ones and keeps the order of its feed.
 * An entry that repeats an id of its own feed is dropped. Every feed is sorted by date before
 * its newest RSS_PER_FEED_ENTRIES are taken, so a feed that lists its oldest entries first
 * (some do) still contributes its newest.
 * @param feeds the feeds that have data to show (at least one)
 * @param now the current time in milliseconds
 * @returns the card body: up to RSS_MAX_ENTRIES entries; `stale` when every feed is failing; null
 *   when the feeds have no entry at all
 */
export function buildRssBody(feeds: readonly RssFeedSnapshot[], now: number): RssListBody | null {
  interface Ranked {
    readonly entry: RssEntry;
    readonly feedIndex: number;
    readonly position: number;
  }
  const ranked: Ranked[] = [];
  const byDate = (a: Ranked, b: Ranked): number =>
    (b.entry.published ?? Number.NEGATIVE_INFINITY) - (a.entry.published ?? Number.NEGATIVE_INFINITY) ||
    a.feedIndex - b.feedIndex ||
    a.position - b.position;
  feeds.forEach((feed, feedIndex) => {
    const seen = new Set<string>();
    const own: Ranked[] = [];
    for (const entry of feed.entries) {
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
      own.push({
        entry: {
          feed: feed.name.slice(0, RSS_FEED_NAME_MAX_LENGTH),
          title: entry.title,
          text: entry.text,
          // A date in the future (a wrong clock in the feed) counts as now, so it cannot pin the entry on top.
          published: entry.published === null ? null : Math.min(entry.published, now),
        },
        feedIndex,
        position: own.length,
      });
    }
    ranked.push(...own.toSorted(byDate).slice(0, RSS_PER_FEED_ENTRIES));
  });
  ranked.sort(byDate);
  if (ranked.length === 0) return null;
  return {
    kind: "feed",
    feeds: feeds.length,
    entries: ranked.slice(0, RSS_MAX_ENTRIES).map((item) => item.entry),
    stale: feeds.every((feed) => feed.failing),
  };
}
