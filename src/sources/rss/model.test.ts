import { describe, expect, it } from "vitest";
import {
  buildRssBody,
  feedLabel,
  normalizeFeedUrl,
  RSS_DEFAULT_PAGE_SECONDS,
  RSS_DEFAULT_STYLE,
  RSS_MAX_ENTRIES,
  RSS_MAX_FEEDS,
  RSS_PAGE_SECONDS,
  RSS_PER_FEED_ENTRIES,
  RSS_URL_MAX_LENGTH,
  RssCardSchema,
  RssCheckSchema,
  RssFeedsSchema,
} from "./model";
import { messageCard } from "../../sourcekit/messageCard";
import type { RssFeedSnapshot } from "./model";
import type { FeedEntry } from "./feed";

const NOW = Date.UTC(2026, 11, 7, 12);
const HOUR = 3_600_000;

// A feed entry that is `hoursAgo` old (null: undated).
function entry(id: string, hoursAgo: number | null): FeedEntry {
  return {
    id,
    title: `title ${id}`,
    text: `text ${id}`,
    published: hoursAgo === null ? null : NOW - hoursAgo * HOUR,
  };
}

// A feed that refreshes fine.
function feed(name: string, entries: FeedEntry[], failing = false): RssFeedSnapshot {
  return { name, entries, failing };
}

// A feed with 30 entries, each one hour older than the one before.
const many = (name: string): RssFeedSnapshot =>
  feed(
    name,
    Array.from({ length: 30 }, (_, i) => entry(`${name}${i}`, i)),
  );

it("offers the default time per page first", () => {
  expect(RSS_PAGE_SECONDS[0]).toBe(RSS_DEFAULT_PAGE_SECONDS);
});

describe("normalizeFeedUrl", () => {
  it("accepts http and https addresses and drops the fragment", () => {
    expect(normalizeFeedUrl(" https://example.org/feed.xml#top ")).toBe("https://example.org/feed.xml");
    expect(normalizeFeedUrl("http://192.168.1.5:8080/rss?x=1")).toBe("http://192.168.1.5:8080/rss?x=1");
    expect(normalizeFeedUrl("HTTPS://Example.org")).toBe("https://example.org/");
  });

  it("refuses everything else", () => {
    const refused = [
      "",
      "   ",
      "example.org/feed",
      "ftp://example.org/feed",
      "file:///C:/feed.xml",
      "javascript:alert(1)",
      "https://user:secret@example.org/feed",
      "https://user@example.org/feed",
      "https://exam ple.org/feed",
      "https://",
      `https://example.org/${"a".repeat(RSS_URL_MAX_LENGTH)}`,
    ];
    for (const text of refused) expect(normalizeFeedUrl(text), text).toBeNull();
  });

  it("refuses an address that only grows too long when it is normalized", () => {
    // Every space-free character below is encoded as three characters ("%xx") by the URL parser.
    const encoded = `https://example.org/${"é".repeat(800)}`;
    expect(encoded.length).toBeLessThan(RSS_URL_MAX_LENGTH);
    expect(normalizeFeedUrl(encoded)).toBeNull();
  });
});

describe("RssFeedsSchema", () => {
  it("keeps unique usable addresses in order", () => {
    const parsed = RssFeedsSchema.parse([
      "https://a.example/feed",
      "not an address",
      "https://b.example/feed",
      "https://a.example/feed",
    ]);
    expect(parsed).toEqual(["https://a.example/feed", "https://b.example/feed"]);
  });

  it("refuses a list that is too long or holds non-strings", () => {
    expect(
      RssFeedsSchema.safeParse(Array.from({ length: RSS_MAX_FEEDS + 1 }, () => "https://a.example/")).success,
    ).toBe(false);
    expect(RssFeedsSchema.safeParse([42]).success).toBe(false);
    expect(RssFeedsSchema.safeParse("https://a.example/").success).toBe(false);
  });
});

describe("feedLabel", () => {
  it("shows host and path without scheme, www and trailing slash", () => {
    expect(feedLabel("https://www.example.org/")).toBe("example.org");
    expect(feedLabel("https://example.org/news/feed.xml")).toBe("example.org/news/feed.xml");
    expect(feedLabel("https://example.org/feed/?lang=de")).toBe("example.org/feed/?lang=de");
    expect(feedLabel("https://example.org/feed/")).toBe("example.org/feed");
  });

  it("returns something that is no address as it is", () => {
    expect(feedLabel("nonsense")).toBe("nonsense");
  });
});

describe("RssCheckSchema", () => {
  it("accepts the two answers and nothing else", () => {
    expect(RssCheckSchema.safeParse({ ok: true, title: "T", entries: 3 }).success).toBe(true);
    expect(RssCheckSchema.safeParse({ ok: false, reason: "not-feed" }).success).toBe(true);
    expect(RssCheckSchema.safeParse({ ok: false, reason: "whatever" }).success).toBe(false);
    expect(RssCheckSchema.safeParse({ ok: true, title: "T", entries: -1 }).success).toBe(false);
    expect(RssCheckSchema.safeParse({ ok: "yes" }).success).toBe(false);
  });
});

describe("buildRssBody", () => {
  it("merges the feeds, newest first", () => {
    const body = buildRssBody(
      [feed("A", [entry("a1", 5), entry("a2", 1)]), feed("B", [entry("b1", 3), entry("b2", 10)])],
      NOW,
    );
    expect(body?.entries.map((e) => e.title)).toEqual(["title a2", "title b1", "title a1", "title b2"]);
    expect(body?.entries.map((e) => e.feed)).toEqual(["A", "B", "A", "B"]);
    expect(body).toMatchObject({ kind: "feed", feeds: 2, stale: false });
  });

  it("puts undated entries after the dated ones, in feed order", () => {
    const body = buildRssBody(
      [feed("A", [entry("a1", null), entry("a2", null)]), feed("B", [entry("b1", null), entry("b2", 2)])],
      NOW,
    );
    expect(body?.entries.map((e) => e.title)).toEqual(["title b2", "title a1", "title a2", "title b1"]);
  });

  it("breaks ties by feed and then by position", () => {
    const body = buildRssBody(
      [feed("A", [entry("a1", 1), entry("a2", 1)]), feed("B", [entry("b1", 1)])],
      NOW,
    );
    expect(body?.entries.map((e) => e.title)).toEqual(["title a1", "title a2", "title b1"]);
  });

  it("drops a repeated id of the same feed but not of another feed", () => {
    const body = buildRssBody([feed("A", [entry("x", 2), entry("x", 1)]), feed("B", [entry("x", 3)])], NOW);
    expect(body?.entries.map((e) => e.feed)).toEqual(["A", "B"]);
  });

  it("counts a date in the future as now", () => {
    const body = buildRssBody([feed("A", [entry("a1", 1), entry("a2", -48)])], NOW);
    expect(body?.entries.map((e) => e.published)).toEqual([NOW, NOW - HOUR]);
  });

  it("limits the entries of one feed and of the card", () => {
    const one = buildRssBody([many("A")], NOW);
    expect(one?.entries).toHaveLength(RSS_PER_FEED_ENTRIES);
    const three = buildRssBody([many("A"), many("B"), many("C")], NOW);
    expect(three?.entries).toHaveLength(RSS_MAX_ENTRIES);
  });

  it("takes the newest entries of a feed that lists the oldest first", () => {
    const oldestFirst = feed(
      "A",
      Array.from({ length: 30 }, (_, i) => entry(`a${i}`, 30 - i)),
    );
    const body = buildRssBody([oldestFirst], NOW);
    expect(body?.entries.map((e) => e.title)).toEqual(
      Array.from({ length: RSS_PER_FEED_ENTRIES }, (_, i) => `title a${29 - i}`),
    );
  });

  it("cuts a long feed name", () => {
    const body = buildRssBody([feed("n".repeat(500), [entry("a", 1)])], NOW);
    expect(body?.entries[0]?.feed.length).toBeLessThan(500);
  });

  it("is stale only when every feed is failing", () => {
    const partly = buildRssBody([feed("A", [entry("a", 1)], true), feed("B", [entry("b", 1)])], NOW);
    expect(partly?.stale).toBe(false);
    const all = buildRssBody([feed("A", [entry("a", 1)], true), feed("B", [entry("b", 1)], true)], NOW);
    expect(all?.stale).toBe(true);
  });

  it("returns null when the feeds have no entries", () => {
    expect(buildRssBody([feed("A", []), feed("B", [])], NOW)).toBeNull();
  });

  it("builds a body the card schema accepts", () => {
    const body = buildRssBody([feed("A", [entry("a", 1), entry("b", null)])], NOW);
    expect(RssCardSchema.safeParse({ style: RSS_DEFAULT_STYLE, pageSeconds: 30, body }).success).toBe(true);
  });
});

describe("RssCardSchema", () => {
  it("accepts a message card and refuses a list without entries", () => {
    const message = messageCard("offline", "t", "d");
    const card = { style: RSS_DEFAULT_STYLE, pageSeconds: 30 };
    expect(RssCardSchema.safeParse({ ...card, body: message }).success).toBe(true);
    expect(RssCardSchema.safeParse({ ...card, pageSeconds: 45, body: message }).success).toBe(false);
    const empty = { kind: "feed", feeds: 1, entries: [], stale: false };
    expect(RssCardSchema.safeParse({ ...card, body: empty }).success).toBe(false);
  });
});

/**
 * Whether the card schema accepts a card with a list body, built from valid parts with some replaced.
 * @param body the values of the list body to replace
 * @param entryPatch the values of the one entry to replace
 * @returns true when the card is accepted
 */
function acceptsList(body: Record<string, unknown> = {}, entryPatch: Record<string, unknown> = {}): boolean {
  const oneEntry = { feed: "A", title: "t", text: "x", published: null, ...entryPatch };
  return RssCardSchema.safeParse({
    style: RSS_DEFAULT_STYLE,
    pageSeconds: 30,
    body: { kind: "feed", feeds: 1, entries: [oneEntry], stale: false, ...body },
  }).success;
}

/**
 * A list of valid entries for the card schema.
 * @param count how many entries
 * @returns the entries
 */
function validEntries(count: number): unknown[] {
  return Array.from({ length: count }, () => ({ feed: "A", title: "t", text: "x", published: null }));
}

describe("normalizeFeedUrl: limits and structure", () => {
  it("refuses white space inside the address that the URL parser would encode", () => {
    expect(normalizeFeedUrl("https://example.org/a b")).toBeNull();
    expect(normalizeFeedUrl("https://example.org/a\tb")).toBeNull();
  });

  it("refuses an address whose length only fits once the fragment is cut off", () => {
    expect(normalizeFeedUrl(`https://example.org/#${"a".repeat(RSS_URL_MAX_LENGTH)}`)).toBeNull();
  });

  it("accepts an address of exactly the longest length", () => {
    const prefix = "https://example.org/";
    const address = prefix + "a".repeat(RSS_URL_MAX_LENGTH - prefix.length);
    expect(normalizeFeedUrl(address)).toBe(address);
    expect(normalizeFeedUrl(`${address}a`)).toBeNull();
  });

  it("refuses an address with a password but no user name", () => {
    expect(normalizeFeedUrl("https://:secret@example.org/feed")).toBeNull();
  });
});

describe("feedLabel: details", () => {
  it("takes only a leading www. off the host", () => {
    expect(feedLabel("https://cdn.www.example.org/feed")).toBe("cdn.www.example.org/feed");
  });

  it("leaves out the root path but keeps the query", () => {
    expect(feedLabel("https://example.org/?x=1")).toBe("example.org?x=1");
  });
});

describe("RssCardSchema: the list body", () => {
  it("accepts a valid list and refuses an entry without its parts", () => {
    expect(acceptsList()).toBe(true);
    expect(acceptsList({ entries: [{}] })).toBe(false);
    expect(acceptsList({}, { feed: undefined })).toBe(false);
    expect(acceptsList({}, { title: undefined })).toBe(false);
    expect(acceptsList({}, { text: undefined })).toBe(false);
    expect(acceptsList({}, { published: undefined })).toBe(false);
  });

  it("accepts the longest feed name, title and text and refuses one character more", () => {
    expect(acceptsList({}, { feed: "f".repeat(80) })).toBe(true);
    expect(acceptsList({}, { feed: "f".repeat(81) })).toBe(false);
    expect(acceptsList({}, { title: "t".repeat(300) })).toBe(true);
    expect(acceptsList({}, { title: "t".repeat(301) })).toBe(false);
    expect(acceptsList({}, { text: "x".repeat(400) })).toBe(true);
    expect(acceptsList({}, { text: "x".repeat(401) })).toBe(false);
  });

  it("takes a publication time that is a whole number or null", () => {
    expect(acceptsList({}, { published: NOW })).toBe(true);
    expect(acceptsList({}, { published: 1.5 })).toBe(false);
    expect(acceptsList({}, { published: "now" })).toBe(false);
  });

  it("accepts 1 to RSS_MAX_FEEDS feeds", () => {
    expect(acceptsList({ feeds: 0 })).toBe(false);
    expect(acceptsList({ feeds: 2 })).toBe(true);
    expect(acceptsList({ feeds: RSS_MAX_FEEDS })).toBe(true);
    expect(acceptsList({ feeds: RSS_MAX_FEEDS + 1 })).toBe(false);
    expect(acceptsList({ feeds: 1.5 })).toBe(false);
  });

  it("accepts 1 to RSS_MAX_ENTRIES entries", () => {
    expect(acceptsList({ entries: validEntries(0) })).toBe(false);
    expect(acceptsList({ entries: validEntries(RSS_MAX_ENTRIES) })).toBe(true);
    expect(acceptsList({ entries: validEntries(RSS_MAX_ENTRIES + 1) })).toBe(false);
  });

  it("needs the stale flag and refuses another kind", () => {
    expect(acceptsList({ stale: undefined })).toBe(false);
    expect(acceptsList({ kind: "other" })).toBe(false);
  });
});

describe("buildRssBody: undated entries", () => {
  it("keeps an entry without a date undated", () => {
    const body = buildRssBody([feed("A", [entry("a1", null), entry("a2", 1)])], NOW);
    expect(body?.entries.map((e) => e.published)).toEqual([NOW - HOUR, null]);
  });
});
