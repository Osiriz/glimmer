import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RSS_DEFAULT_STYLE, RssCardSchema } from "../model";
import type { RssCard } from "../model";
import type { FetchLike, FetchResponse } from "../../../core/http";
import { digitGroups } from "../../../testUtils";
import {
  POLL_INTERVAL_MS,
  RATE_LIMIT_DELAY_MS,
  RESUME_DELAY_MS,
  RETRY_BASE_MS,
  RssService,
  STALE_AFTER_FAILURES,
} from "./service";

const A = "https://a.example/feed.xml";
const B = "https://b.example/rss?token=SECRET-TOKEN";
const START = Date.UTC(2026, 11, 7, 12);

// A feed with the given titles, published one hour apart (the first is the newest).
function feedXml(name: string, headlines: string[], base = START - 3_600_000): string {
  const items = headlines.map(
    (title, i) =>
      `<item><title>${title}</title><description>about ${title}</description><guid>${title}</guid>` +
      `<pubDate>${new Date(base - i * 3_600_000).toUTCString()}</pubDate></item>`,
  );
  return `<rss><channel><title>${name}</title>${items.join("")}</channel></rss>`;
}

function reply(status: number, body: string): FetchResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: () => Promise.resolve(new TextEncoder().encode(body).buffer as ArrayBuffer),
  };
}

type Answer = () => FetchResponse | Error;

function setup(initial: Record<string, Answer>) {
  const answers = new Map(Object.entries(initial));
  const cards: RssCard[] = [];
  const warnings: string[] = [];
  const notices: string[] = [];
  const requested: string[] = [];
  const hold = { promise: null as Promise<void> | null };
  const fetchFn: FetchLike = async (url) => {
    requested.push(url);
    if (hold.promise) await hold.promise;
    const result = answers.get(url)?.() ?? new Error("unknown feed");
    return result instanceof Error ? Promise.reject(result) : result;
  };
  const log = {
    info: vi.fn(),
    notice: vi.fn((message: string) => void notices.push(message)),
    warn: (message: string) => void warnings.push(message),
  };
  const service = new RssService({
    fetchFn,
    onCard: (card) => cards.push(RssCardSchema.parse(card)),
    log,
  });
  return {
    service,
    cards,
    warnings,
    notices,
    log,
    hold,
    requested,
    count: (url: string) => requested.filter((entry) => entry === url).length,
    answer: (url: string, answer: Answer) => void answers.set(url, answer),
  };
}

const ok =
  (name: string, headlines: string[]): Answer =>
  () =>
    reply(200, feedXml(name, headlines));
const down: Answer = () => new Error("offline");

function titles(card: RssCard | undefined): string[] {
  if (card?.body.kind !== "feed") throw new Error(`expected a feed card, got ${JSON.stringify(card)}`);
  return card.body.entries.map((entry) => entry.title);
}

function wording(card: RssCard | undefined): string[] {
  if (card?.body.kind !== "message") throw new Error(`expected a message card, got ${JSON.stringify(card)}`);
  return [card.body.title, card.body.detail];
}

function reason(card: RssCard | undefined): string {
  if (card?.body.kind !== "message") throw new Error(`expected a message card, got ${JSON.stringify(card)}`);
  return card.body.reason;
}

// Let queued promise continuations run (several awaits deep).
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("RssService polling", () => {
  it("asks every feed once and publishes one merged card", async () => {
    const s = setup({ [A]: ok("Feed A", ["a1", "a2"]), [B]: ok("Feed B", ["b1"]) });
    s.service.start([A, B], RSS_DEFAULT_STYLE, 30);
    await settle();
    expect(s.requested).toEqual([A, B]);
    expect(s.cards).toHaveLength(1);
    expect(titles(s.cards[0]).toSorted()).toEqual(["a1", "a2", "b1"]);
    expect(s.cards[0]?.style).toEqual(RSS_DEFAULT_STYLE);
    expect(s.cards[0]?.pageSeconds).toBe(30);
    s.service.stop();
  });

  it("waits for the slowest feed before the first card", async () => {
    const s = setup({ [A]: ok("Feed A", ["a1"]), [B]: ok("Feed B", ["b1"]) });
    let release!: () => void;
    s.hold.promise = new Promise<void>((resolve) => {
      release = resolve;
    });
    s.service.start([A, B], RSS_DEFAULT_STYLE, 30);
    await settle();
    expect(s.cards).toHaveLength(0);
    s.hold.promise = null;
    release();
    await settle();
    expect(s.cards).toHaveLength(1);
    s.service.stop();
  });

  it("asks each feed again every five minutes and publishes only changes", async () => {
    const s = setup({ [A]: ok("Feed A", ["a1"]), [B]: ok("Feed B", ["b1"]) });
    s.service.start([A, B], RSS_DEFAULT_STYLE, 30);
    await settle();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS - 1);
    expect(s.requested).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.count(A)).toBe(2);
    expect(s.count(B)).toBe(2);
    expect(s.cards).toHaveLength(1);

    s.answer(B, ok("Feed B", ["b2", "b1"]));
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(s.cards).toHaveLength(2);
    expect(titles(s.cards[1])).toContain("b2");
    s.service.stop();
  });

  it("names a feed by its address when it has no title", async () => {
    const s = setup({ [A]: () => reply(200, "<rss><channel><item><title>x</title></item></channel></rss>") });
    s.service.start([A], RSS_DEFAULT_STYLE, 30);
    await settle();
    const body = s.cards[0]?.body;
    expect(body?.kind === "feed" && body.entries[0]?.feed).toBe("a.example/feed.xml");
    s.service.stop();
  });

  it("shows a message when the feeds have no entries", async () => {
    const s = setup({ [A]: () => reply(200, "<rss><channel><title>t</title></channel></rss>") });
    s.service.start([A], RSS_DEFAULT_STYLE, 30);
    await settle();
    expect(reason(s.cards[0])).toBe("not-found");
    s.service.stop();
  });
});

describe("RssService failures", () => {
  it("keeps showing the feeds that answer when one fails", async () => {
    const s = setup({ [A]: ok("Feed A", ["a1"]), [B]: down });
    s.service.start([A, B], RSS_DEFAULT_STYLE, 30);
    await settle();
    expect(titles(s.cards[0])).toEqual(["a1"]);
    expect(s.cards[0]?.body).toMatchObject({ feeds: 1, stale: false });
    expect(s.warnings).toHaveLength(1);
    s.service.stop();
  });

  it("names the failure by its code and never logs an address or a token", async () => {
    const s = setup({ [A]: down, [B]: down });
    s.service.start([A, B], RSS_DEFAULT_STYLE, 30);
    await settle();
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS * 10);
    expect(s.warnings.length).toBe(2);
    for (const line of s.warnings) {
      expect(line).not.toContain("example");
      expect(line).not.toContain("SECRET-TOKEN");
    }
    s.service.stop();
  });

  it("shows a message by the kind of the failure when no feed ever answered", async () => {
    const cases: [Answer, string][] = [
      [down, "offline"],
      [() => reply(429, ""), "rate-limited"],
      [() => reply(200, "<html></html>"), "internal"],
      [() => reply(500, ""), "unresponsive"],
    ];
    for (const [answer, expected] of cases) {
      const s = setup({ [A]: answer });
      s.service.start([A], RSS_DEFAULT_STYLE, 30);
      await settle();
      expect(reason(s.cards[0])).toBe(expected);
      s.service.stop();
    }
  });

  it("gives every message a headline and an explanation, each a different one", async () => {
    const seen = new Set<string>();
    const answers: Answer[] = [
      down,
      () => reply(429, ""),
      () => reply(200, "<html></html>"),
      () => reply(500, ""),
    ];
    for (const answer of answers) {
      const s = setup({ [A]: answer });
      s.service.start([A], RSS_DEFAULT_STYLE, 30);
      await settle();
      const [title, detail] = wording(s.cards[0]);
      expect(title?.trim()).not.toBe("");
      expect(detail?.trim()).not.toBe("");
      seen.add(String(title));
      s.service.stop();
    }
    // The feeds answered, they just hold nothing.
    const empty = setup({ [A]: () => reply(200, "<rss><channel><title>t</title></channel></rss>") });
    empty.service.start([A], RSS_DEFAULT_STYLE, 30);
    await settle();
    const [title, detail] = wording(empty.cards[0]);
    expect(title?.trim()).not.toBe("");
    expect(detail?.trim()).not.toBe("");
    seen.add(String(title));
    expect(seen.size).toBe(5);
    empty.service.stop();
  });

  it("backs off up to the poll interval, and much longer after an HTTP 429", async () => {
    const s = setup({ [A]: down });
    s.service.start([A], RSS_DEFAULT_STYLE, 30);
    await settle();
    expect(s.count(A)).toBe(1);
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    expect(s.count(A)).toBe(2);
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS * 2);
    expect(s.count(A)).toBe(3);
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3);
    // 30 s, 60 s, 120 s, 240 s, then 300 s: the delay never exceeds the poll interval.
    expect(s.count(A)).toBeLessThanOrEqual(3 + 2 + 3 + 1);
    s.service.stop();

    const limited = setup({ [A]: () => reply(429, "") });
    limited.service.start([A], RSS_DEFAULT_STYLE, 30);
    await settle();
    await vi.advanceTimersByTimeAsync(RATE_LIMIT_DELAY_MS - 1);
    expect(limited.count(A)).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(limited.count(A)).toBe(2);
    limited.service.stop();
  });

  it("keeps the last entries, marks the card stale when every feed keeps failing and recovers", async () => {
    const s = setup({ [A]: ok("Feed A", ["a1"]) });
    s.service.start([A], RSS_DEFAULT_STYLE, 30);
    await settle();
    s.answer(A, down);
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(s.cards).toHaveLength(1);
    for (let i = 1; i < STALE_AFTER_FAILURES; i += 1)
      await vi.advanceTimersByTimeAsync(RETRY_BASE_MS * 2 ** i);
    const stale = s.cards.at(-1);
    expect(titles(stale)).toEqual(["a1"]);
    expect(stale?.body).toMatchObject({ stale: true });

    s.answer(A, ok("Feed A", ["a1"]));
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(s.cards.at(-1)?.body).toMatchObject({ stale: false });
    expect(s.notices).toHaveLength(1);
    s.service.stop();
  });

  it("treats an error that is no feed error as internal", async () => {
    const s = setup({ [A]: ok("Feed A", ["a1"]) });
    s.service.start([A], RSS_DEFAULT_STYLE, 30);
    await settle();
    s.answer(A, down);
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    s.answer(A, ok("Feed A", ["a1"]));
    s.log.notice.mockImplementation(() => {
      throw new Error("log broke");
    });
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    expect(s.warnings.some((line) => line.includes("internal"))).toBe(true);
    s.service.stop();
  });
});

describe("RssService stop and restart", () => {
  it("stops all requests", async () => {
    const s = setup({ [A]: ok("Feed A", ["a1"]) });
    s.service.start([A], RSS_DEFAULT_STYLE, 30);
    await settle();
    s.service.stop();
    s.service.stop();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3);
    expect(s.count(A)).toBe(1);
  });

  it("ignores an answer that arrives after the stop", async () => {
    const s = setup({ [A]: ok("Feed A", ["a1"]), [B]: down });
    let release!: () => void;
    s.hold.promise = new Promise<void>((resolve) => {
      release = resolve;
    });
    s.service.start([A, B], RSS_DEFAULT_STYLE, 30);
    await settle();
    s.service.stop();
    release();
    await settle();
    expect(s.cards).toHaveLength(0);
    expect(s.warnings).toHaveLength(0);
  });

  it("shows the remembered feeds at once and asks nothing while they are fresh", async () => {
    const s = setup({ [A]: ok("Feed A", ["a1"]), [B]: ok("Feed B", ["b1"]) });
    s.service.start([A, B], RSS_DEFAULT_STYLE, 30);
    await settle();
    s.service.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    s.service.start([A, B], RSS_DEFAULT_STYLE, 30);
    // A new run feeds the (re-opened) view again, from the remembered answers.
    expect(s.cards).toHaveLength(2);
    expect(s.cards[1]).toEqual(s.cards[0]);
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS - 60_001);
    expect(s.requested).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requested).toHaveLength(4);
    s.service.stop();
  });

  it("asks again after the interval, but a failure shows the old entries instead of a message", async () => {
    const s = setup({ [A]: ok("Feed A", ["a1"]) });
    s.service.start([A], RSS_DEFAULT_STYLE, 30);
    await settle();
    s.service.stop();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2);
    s.answer(A, down);
    s.service.start([A], RSS_DEFAULT_STYLE, 30);
    await settle();
    expect(s.count(A)).toBe(2);
    expect(s.cards).toHaveLength(2);
    expect(titles(s.cards[1])).toEqual(["a1"]);
    s.service.stop();
  });

  it("forgets feeds that left the list and feeds that never answered", async () => {
    const s = setup({ [A]: ok("Feed A", ["a1"]), [B]: down });
    s.service.start([A, B], RSS_DEFAULT_STYLE, 30);
    await settle();
    s.service.stop();
    s.service.start([B], RSS_DEFAULT_STYLE, 30);
    await settle();
    expect(s.count(B)).toBe(2);
    s.service.stop();
    // A left the list: its remembered entries are gone, so it is asked again at once instead of shown from memory.
    s.answer(A, ok("Feed A", ["a2"]));
    s.service.start([A], RSS_DEFAULT_STYLE, 30);
    await settle();
    expect(s.count(A)).toBe(2);
    expect(titles(s.cards.at(-1))).toEqual(["a2"]);
    s.service.stop();
  });

  it("keeps a fresh feed that stayed in the list and does not ask it again", async () => {
    const s = setup({ [A]: ok("Feed A", ["a1"]), [B]: ok("Feed B", ["b1"]) });
    s.service.start([A], RSS_DEFAULT_STYLE, 30);
    await settle();
    s.service.stop();
    s.service.start([A, B], RSS_DEFAULT_STYLE, 30);
    await settle();
    expect(s.count(A)).toBe(1);
    expect(titles(s.cards.at(-1)).toSorted()).toEqual(["a1", "b1"]);
    s.service.stop();
  });
});

describe("RssService colours and resume", () => {
  it("recolours the card at once without a request", async () => {
    const s = setup({ [A]: ok("Feed A", ["a1"]) });
    s.service.setStyle({ hue: 5, hue2: 40, theme: "light" });
    s.service.start([A], { hue: 1, hue2: 40, theme: "dark" }, 30);
    s.service.setStyle({ hue: 5, hue2: 40, theme: "light" });
    await settle();
    expect(s.cards.map((card) => card.style)).toEqual([{ hue: 5, hue2: 40, theme: "light" }]);
    s.service.setStyle({ hue: 9, hue2: 40, theme: "dark" });
    expect(s.cards.map((card) => card.style.hue)).toEqual([5, 9]);
    expect(s.requested).toHaveLength(1);
    s.service.stop();
  });

  it("changes the time per page at once without a request", async () => {
    const s = setup({ [A]: ok("Feed A", ["a1"]) });
    s.service.setPageSeconds(60);
    expect(s.cards).toHaveLength(0);
    s.service.start([A], RSS_DEFAULT_STYLE, 30);
    s.service.setPageSeconds(100);
    await settle();
    expect(s.cards.map((card) => card.pageSeconds)).toEqual([100]);
    s.service.setPageSeconds(60);
    expect(s.cards.map((card) => card.pageSeconds)).toEqual([100, 60]);
    expect(s.requested).toHaveLength(1);
    s.service.stop();
  });

  it("does nothing on a resume without a run, and refreshes shortly with one", async () => {
    const s = setup({ [A]: ok("Feed A", ["a1"]) });
    s.service.refreshSoon();
    s.service.start([A], RSS_DEFAULT_STYLE, 30);
    await settle();
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS);
    expect(s.count(A)).toBe(2);
    s.service.stop();
  });

  it("does not cut a backoff short or disturb a request that is running", async () => {
    const s = setup({ [A]: down });
    s.service.start([A], RSS_DEFAULT_STYLE, 30);
    await settle();
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS);
    expect(s.count(A)).toBe(1);
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    expect(s.count(A)).toBe(2);
    s.service.stop();

    const busy = setup({ [A]: ok("Feed A", ["a1"]) });
    let release!: () => void;
    busy.hold.promise = new Promise<void>((resolve) => {
      release = resolve;
    });
    busy.service.start([A], RSS_DEFAULT_STYLE, 30);
    await settle();
    busy.service.refreshSoon();
    busy.hold.promise = null;
    release();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS);
    expect(busy.count(A)).toBe(1);
    busy.service.stop();
  });
});

/**
 * The text inside the parentheses of a log line.
 * @param line the log line
 * @returns the text between "(" and ")", "" when there is none
 */
function parenthesized(line: string | undefined): string {
  return /\(([^)]*)\)/.exec(line ?? "")?.[1] ?? "";
}

/**
 * An answer that declares a body far larger than any feed.
 * @returns the response
 */
const oversized: Answer = () => ({
  ...reply(200, ""),
  headers: {
    get: (name: string) => (name.toLowerCase() === "content-length" ? String(3 * 1024 * 1024) : null),
  },
});

describe("RssService: lifecycle details", () => {
  it("replaces a running run when it is started again without a stop", async () => {
    const s = setup({ [A]: ok("Feed A", ["a1"]), [B]: ok("Feed B", ["b1"]) });
    s.service.start([A], RSS_DEFAULT_STYLE, 30);
    await settle();
    s.service.start([B], RSS_DEFAULT_STYLE, 30);
    await settle();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2);
    expect(s.count(A)).toBe(1);
    expect(s.count(B)).toBeGreaterThan(1);
    s.service.stop();
  });

  it("aborts the request that is running when the service stops", async () => {
    const signals: AbortSignal[] = [];
    const service = new RssService({
      fetchFn: (_url, init) => {
        signals.push(init.signal);
        return new Promise<FetchResponse>(() => undefined);
      },
      onCard: () => undefined,
      log: { info: () => undefined, notice: () => undefined, warn: () => undefined },
    });
    service.start([A], RSS_DEFAULT_STYLE, 30);
    await settle();
    expect(signals.length).toBe(1);
    expect(signals[0]?.aborted).toBe(false);
    service.stop();
    expect(signals[0]?.aborted).toBe(true);
  });

  it("starts no new request after an answer that arrives once the service stopped", async () => {
    const s = setup({ [A]: ok("Feed A", ["a1"]) });
    let release!: () => void;
    s.hold.promise = new Promise<void>((resolve) => {
      release = resolve;
    });
    s.service.start([A], RSS_DEFAULT_STYLE, 30);
    await settle();
    s.service.stop();
    s.hold.promise = null;
    release();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3);
    expect(s.count(A)).toBe(1);
    expect(s.cards).toHaveLength(0);
  });

  it("asks again at once when the remembered answer is due exactly now or expired", async () => {
    for (const wait of [POLL_INTERVAL_MS, POLL_INTERVAL_MS * 2]) {
      const s = setup({ [A]: ok("Feed A", ["a1"]) });
      s.service.start([A], RSS_DEFAULT_STYLE, 30);
      await settle();
      expect(s.cards).toHaveLength(1);
      s.service.stop();
      await vi.advanceTimersByTimeAsync(wait);
      s.service.start([A], RSS_DEFAULT_STYLE, 30);
      // The old answer is not shown on its own: the card waits for the new request.
      expect(s.cards).toHaveLength(1);
      await settle();
      expect(s.count(A)).toBe(2);
      s.service.stop();
    }
  });

  it("refreshes a remembered feed that still waits for its timer when the system resumes", async () => {
    const s = setup({ [A]: ok("Feed A", ["a1"]) });
    s.service.start([A], RSS_DEFAULT_STYLE, 30);
    await settle();
    s.service.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    s.service.start([A], RSS_DEFAULT_STYLE, 30);
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS);
    expect(s.count(A)).toBe(2);
    s.service.stop();
  });

  it("starts no second request for a feed whose request is still running on a resume", async () => {
    const s = setup({ [A]: ok("Feed A", ["a1"]) });
    let release!: () => void;
    s.hold.promise = new Promise<void>((resolve) => {
      release = resolve;
    });
    s.service.start([A], RSS_DEFAULT_STYLE, 30);
    await settle();
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS * 2);
    expect(s.count(A)).toBe(1);
    s.hold.promise = null;
    release();
    await settle();
    s.service.stop();
  });
});

describe("RssService: logs and messages", () => {
  it("logs the position of a failing feed and its HTTP status, and nothing else", async () => {
    const s = setup({ [A]: ok("Feed A", ["a1"]), [B]: () => reply(500, "") });
    s.service.start([A, B], RSS_DEFAULT_STYLE, 30);
    await settle();
    expect(s.warnings).toHaveLength(1);
    expect(digitGroups(s.warnings[0] ?? "")).toEqual(["2", "500"]);
    expect(parenthesized(s.warnings[0])).toBe("http 500");
    s.service.stop();
  });

  it("logs a failure without an HTTP status by its kind and cause", async () => {
    const s = setup({ [A]: ok("Feed A", ["a1"]), [B]: down });
    s.service.start([A, B], RSS_DEFAULT_STYLE, 30);
    await settle();
    expect(s.warnings).toHaveLength(1);
    expect(parenthesized(s.warnings[0])).toBe("network Error");
    s.service.stop();
  });

  it("logs the position of a feed that answers again", async () => {
    const s = setup({ [A]: ok("Feed A", ["a1"]), [B]: down });
    s.service.start([A, B], RSS_DEFAULT_STYLE, 30);
    await settle();
    s.answer(B, ok("Feed B", ["b1"]));
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    expect(s.notices).toHaveLength(1);
    expect(digitGroups(s.notices[0] ?? "")[0]).toBe("2");
    s.service.stop();
  });

  it("reports a failing feed once over several starts, and anew when it moves in the list", async () => {
    const s = setup({ [A]: ok("Feed A", ["a1"]), [B]: down });
    s.service.start([A, B], RSS_DEFAULT_STYLE, 30);
    await settle();
    s.service.start([A, B], RSS_DEFAULT_STYLE, 30);
    await settle();
    expect(s.warnings).toHaveLength(1);
    s.service.start([B, A], RSS_DEFAULT_STYLE, 30);
    await settle();
    expect(s.warnings).toHaveLength(2);
    expect(digitGroups(s.warnings[1] ?? "")[0]).toBe("1");
    s.service.stop();
  });

  it("shows the message of an unexpected answer for an oversized body", async () => {
    const s = setup({ [A]: oversized });
    s.service.start([A], RSS_DEFAULT_STYLE, 30);
    await settle();
    expect(reason(s.cards[0])).toBe("internal");
    s.service.stop();
  });

  it("shows the message of an unexpected answer for an error that is no feed error", async () => {
    const s = setup({ [A]: down });
    s.service.start([A], RSS_DEFAULT_STYLE, 30);
    await settle();
    expect(reason(s.cards[0])).toBe("offline");
    s.answer(A, () => {
      const answer = reply(200, "");
      // A bug while the answer is handled, not a failed request.
      Object.defineProperty(answer, "status", {
        get: () => {
          throw new Error(`cannot read ${A}`);
        },
      });
      return answer;
    });
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    expect(reason(s.cards.at(-1))).toBe("internal");
    // Only the name: the text of such an error could hold the address of the feed.
    expect(s.warnings.at(-1)).toMatch(/\(internal\b[^)]*Error\)/);
    expect(s.warnings.join()).not.toContain("a.example");
    s.service.stop();
  });
});

describe("RssService after the system clock was set back", () => {
  const HOUR = 60 * 60_000;

  it("keeps a backoff at its planned length after a resume", async () => {
    const s = setup({ [A]: () => reply(429, "") });
    s.service.start([A], RSS_DEFAULT_STYLE, 30);
    await settle();
    s.answer(A, ok("Feed A", ["a1"]));
    vi.setSystemTime(Date.now() - HOUR);
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RATE_LIMIT_DELAY_MS - 1);
    expect(s.count(A)).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.count(A)).toBe(2);
    s.service.stop();
  });

  it("asks a remembered feed again after a restart no later than the poll that was planned", async () => {
    const s = setup({ [A]: ok("Feed A", ["a1"]) });
    s.service.start([A], RSS_DEFAULT_STYLE, 30);
    await settle();
    s.service.stop();
    vi.setSystemTime(Date.now() - HOUR);
    s.service.start([A], RSS_DEFAULT_STYLE, 30);
    await settle();
    expect(s.count(A)).toBe(1);
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS - 1);
    expect(s.count(A)).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.count(A)).toBe(2);
    s.service.stop();
  });
});
