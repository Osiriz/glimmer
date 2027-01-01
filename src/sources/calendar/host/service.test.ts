import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FetchLike, FetchResponse } from "../../../core/http";
import { CALENDAR_POLL_INTERVAL_MS } from "../intervals";
import { CALENDAR_DEFAULT_STYLE, CALENDAR_TEXT_MAX_LENGTH, CalendarCardSchema } from "../model";
import type { CalendarCard, CalendarEntry } from "../model";
import {
  CalendarService,
  RATE_LIMIT_DELAY_MS,
  RENEW_AT_LEAST_MS,
  RENEW_AT_MOST_MS,
  RESUME_DELAY_MS,
  RETRY_BASE_MS,
  STALE_AFTER_FAILURES,
} from "./service";
import type { StoredCalendar } from "./store";

const A = "https://a.example/private-KEY/a.ics";
const B = "https://b.example/b.ics";
// 25 December 2026, 10:00 in Berlin.
const START = Date.UTC(2026, 11, 25, 9);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const STYLE = CALENDAR_DEFAULT_STYLE;

const entry = (digit: string, kind: "url" | "file" = "url"): CalendarEntry => ({
  id: digit.repeat(32),
  kind,
  name: `Calendar ${digit}`,
});
const a = entry("a");
const b = entry("b");
const file = entry("f", "file");

const stamp = (ms: number): string => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, "");
// A calendar with one-hour events that begin at the given times.
function ics(events: Record<string, number>): string {
  const list = Object.entries(events).map(
    ([title, start]) =>
      `BEGIN:VEVENT\r\nUID:${title}\r\nSUMMARY:${title}\r\nDTSTART:${stamp(start)}\r\nDURATION:PT1H\r\nEND:VEVENT\r\n`,
  );
  return `BEGIN:VCALENDAR\r\n${list.join("")}END:VCALENDAR\r\n`;
}

type Answer = string | number | Error;
function setup(initial: Record<string, Answer>, stored: Record<string, StoredCalendar | null> = {}) {
  const answers = new Map(Object.entries(initial));
  const kept = new Map<string, StoredCalendar | null>([
    [a.id, { kind: "url", content: A }],
    [b.id, { kind: "url", content: B }],
    ...Object.entries(stored),
  ]);
  const cards: CalendarCard[] = [];
  const requested: string[] = [];
  const signals: AbortSignal[] = [];
  const hold = { promise: null as Promise<void> | null };
  const log = { info: vi.fn(), notice: vi.fn(), warn: vi.fn<(message: string) => void>() };
  const load = vi.fn((id: string) => Promise.resolve(kept.get(id) ?? null));
  const fetchFn: FetchLike = async (url, init) => {
    requested.push(url);
    signals.push(init.signal);
    if (hold.promise) await hold.promise;
    const answer = answers.get(url) ?? new Error("unknown");
    if (answer instanceof Error) throw answer;
    const status = typeof answer === "number" ? answer : 200;
    return {
      ok: status < 300,
      status,
      headers: { get: () => null },
      json: () => Promise.reject(new Error("json() must not be used")),
      arrayBuffer: () => Promise.resolve(new TextEncoder().encode(String(answer)).buffer as ArrayBuffer),
    } satisfies FetchResponse;
  };
  const service = new CalendarService({
    fetchFn,
    store: { load },
    onCard: (card) => cards.push(CalendarCardSchema.parse(card)),
    log,
    zone: () => "Europe/Berlin",
  });
  return { service, cards, requested, signals, hold, log, load, answers, kept };
}

function shown(card: CalendarCard | undefined) {
  if (card?.body.kind !== "agenda") throw new Error(`expected an agenda, got ${JSON.stringify(card)}`);
  return card.body;
}
const titles = (card: CalendarCard | undefined): string[] => shown(card).events.map(({ title }) => title);
function reason(card: CalendarCard | undefined): string {
  if (card?.body.kind !== "message") throw new Error(`expected a message, got ${JSON.stringify(card)}`);
  return card.body.reason;
}
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("CalendarService", () => {
  it("reads every calendar once and publishes one card with the events of all", async () => {
    const s = setup(
      { [A]: ics({ a1: START + DAY }), [B]: ics({ b1: START + HOUR }) },
      { [file.id]: { kind: "file", content: ics({ f1: START + 2 * HOUR, past: START - DAY }) } },
    );
    s.service.start([a, b, file], STYLE);
    await settle();
    expect(s.requested.toSorted()).toEqual([A, B]);
    expect(s.cards).toHaveLength(1);
    expect(titles(s.cards[0])).toEqual(["b1", "f1", "a1"]);
    expect(shown(s.cards[0])).toMatchObject({ calendars: 3, stale: false, today: "2026-12-25" });
    expect(shown(s.cards[0]).events[0]?.calendar).toBe(b.name);
    s.service.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("asks an address every 15 minutes and reads a file only once", async () => {
    const s = setup({ [A]: ics({ a1: START + DAY }) }, { [file.id]: { kind: "file", content: ics({}) } });
    s.service.start([a, file], STYLE);
    await settle();
    s.answers.set(A, ics({ a2: START + DAY }));
    await vi.advanceTimersByTimeAsync(CALENDAR_POLL_INTERVAL_MS - 1);
    expect(s.requested).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requested).toHaveLength(2);
    expect(titles(s.cards.at(-1))).toEqual(["a2"]);
    expect(s.load.mock.calls.filter(([id]) => id === file.id)).toHaveLength(1);
    s.service.stop();
  });

  it("does not publish an unchanged card", async () => {
    const s = setup({ [A]: ics({ a1: START + 5 * DAY }) });
    s.service.start([a], STYLE);
    await vi.advanceTimersByTimeAsync(3 * HOUR);
    expect(s.requested.length).toBeGreaterThan(5);
    expect(s.cards).toHaveLength(1);
    s.service.stop();
  });

  it("moves on by itself when an event begins, ends and at midnight", async () => {
    const s = setup({ [A]: ics({ now: START + 5 * 60_000, later: START + 3 * DAY }) });
    s.service.start([a], STYLE);
    await settle();
    expect(shown(s.cards.at(-1)).events[0]).toMatchObject({ title: "now", running: false });
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(shown(s.cards.at(-1)).events[0]).toMatchObject({ title: "now", running: true });
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(titles(s.cards.at(-1))).toEqual(["later"]);
    expect(shown(s.cards.at(-1)).today).toBe("2026-12-25");
    await vi.advanceTimersByTimeAsync(13 * HOUR);
    expect(shown(s.cards.at(-1)).today).toBe("2026-12-26");
    s.service.stop();
  });

  it("notices a changed clock without a request", async () => {
    const s = setup({}, { [file.id]: { kind: "file", content: ics({ f1: START + 5 * DAY }) } });
    s.service.start([file], STYLE);
    await settle();
    vi.setSystemTime(START + 2 * DAY);
    expect(RENEW_AT_LEAST_MS).toBe(15 * 60_000);
    await vi.advanceTimersByTimeAsync(RENEW_AT_LEAST_MS);
    expect(shown(s.cards.at(-1)).today).toBe("2026-12-27");
    s.service.stop();
  });

  it("recolours the card without a request, but shows nothing before the first one", async () => {
    const s = setup({ [A]: ics({ a1: START + DAY }) });
    s.service.setStyle(STYLE);
    s.service.start([a], STYLE);
    s.service.setStyle({ ...STYLE, theme: "light" });
    expect(s.cards).toHaveLength(0);
    await settle();
    s.service.setStyle({ ...STYLE, hue: 3 });
    expect(s.cards.map(({ style }) => style)).toEqual([
      { ...STYLE, theme: "light" },
      { ...STYLE, hue: 3 },
    ]);
    expect(s.requested).toHaveLength(1);
    s.service.stop();
  });
});

describe("stop and start", () => {
  it("shows what it knows at once and does not ask again inside the interval", async () => {
    const s = setup(
      { [A]: ics({ a1: START + DAY }) },
      { [file.id]: { kind: "file", content: ics({ f1: START + 2 * DAY }) } },
    );
    s.service.start([a, file], STYLE);
    await settle();
    s.service.stop();
    s.service.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    s.service.start([a, file], STYLE);
    expect(titles(s.cards[1])).toEqual(["a1", "f1"]);
    await vi.advanceTimersByTimeAsync(CALENDAR_POLL_INTERVAL_MS - 60_001);
    expect(s.requested).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requested).toHaveLength(2);
    s.service.stop();
  });

  it("waits for a new answer once the interval is over, and reads a file never again", async () => {
    const s = setup(
      { [A]: ics({ a1: START + DAY }) },
      { [file.id]: { kind: "file", content: ics({ f1: START + 2 * DAY }) } },
    );
    s.service.start([a, file], STYLE);
    await settle();
    s.service.stop();
    vi.setSystemTime(START + CALENDAR_POLL_INTERVAL_MS);
    s.service.start([a, file], STYLE);
    // The remembered events are not shown before the address answered.
    expect(s.cards).toHaveLength(1);
    await settle();
    expect(s.requested).toHaveLength(2);
    s.service.stop();
    s.service.start([a, file], STYLE);
    await settle();
    expect(s.load.mock.calls.filter(([id]) => id === file.id)).toHaveLength(1);
    s.service.stop();
  });

  it("asks again after the interval, and keeps the old events when that fails", async () => {
    const s = setup({ [A]: ics({ a1: START + DAY }) });
    s.service.start([a], STYLE);
    await settle();
    s.service.stop();
    await vi.advanceTimersByTimeAsync(CALENDAR_POLL_INTERVAL_MS);
    s.answers.set(A, 500);
    s.service.start([a], STYLE);
    await settle();
    expect(s.requested).toHaveLength(2);
    expect(titles(s.cards.at(-1))).toEqual(["a1"]);
    s.service.stop();
  });

  it("makes a valid card of an event with a very long title and place", async () => {
    const text = "x".repeat(CALENDAR_TEXT_MAX_LENGTH + 100);
    const s = setup({
      [A]: ics({ [text]: START + DAY }).replace("END:VEVENT", `LOCATION:${text}\r\nEND:VEVENT`),
    });
    s.service.start([a], STYLE);
    await settle();
    expect(() => CalendarCardSchema.parse(s.cards.at(-1))).not.toThrow();
    expect(titles(s.cards.at(-1))[0]).toHaveLength(CALENDAR_TEXT_MAX_LENGTH);
    s.service.stop();
  });

  it("shows an event of today although many whole days that began earlier are running", async () => {
    const holidays = Array.from(
      { length: 100 },
      (_, index) =>
        `BEGIN:VEVENT\r\nUID:h${index}\r\nSUMMARY:h\r\nDTSTART:20261220\r\nDTEND:20270109\r\nEND:VEVENT\r\n`,
    ).join("");
    const s = setup({
      [A]: ics({ meeting: START + HOUR }).replace("END:VCALENDAR", `${holidays}END:VCALENDAR`),
    });
    s.service.start([a], STYLE);
    await settle();
    expect(titles(s.cards.at(-1))[0]).toBe("meeting");
    s.service.stop();
  });

  it("makes no new card every second for events that follow each other so closely", async () => {
    const s = setup({ [A]: ics({ a1: START + 1000, a2: START + 2000, a3: START + 3000 }) });
    s.service.start([a], STYLE);
    await settle();
    await vi.advanceTimersByTimeAsync(RENEW_AT_MOST_MS - 1);
    expect(s.cards).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.cards).toHaveLength(2);
    s.service.stop();
  });

  it("looks 366 days ahead", async () => {
    const s = setup({ [A]: ics({ next: START + 365 * DAY, later: START + 367 * DAY }) });
    s.service.start([a], STYLE);
    await settle();
    expect(titles(s.cards.at(-1))).toEqual(["next"]);
    s.service.stop();
  });

  it("drops the answer of a run that ended, and its request", async () => {
    const s = setup({ [A]: ics({ a1: START + DAY }), [B]: new Error("offline") });
    let release!: () => void;
    s.hold.promise = new Promise<void>((resolve) => {
      release = resolve;
    });
    s.service.start([a, b], STYLE);
    await settle();
    s.service.stop();
    expect(s.signals.every(({ aborted }) => aborted)).toBe(true);
    release();
    await settle();
    expect(s.cards).toHaveLength(0);
    expect(s.log.warn).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("forgets a calendar that left the list", async () => {
    const s = setup({ [A]: ics({ a1: START + DAY }), [B]: ics({ b1: START + DAY }) });
    s.service.start([a, b], STYLE);
    await settle();
    s.service.start([b], STYLE);
    expect(titles(s.cards.at(-1))).toEqual(["b1"]);
    s.service.start([a, b], STYLE);
    await settle();
    expect(s.requested.filter((url) => url === A)).toHaveLength(2);
    expect(s.requested.filter((url) => url === B)).toHaveLength(1);
    s.service.stop();
  });
});

describe("forget", () => {
  it("takes a deleted calendar off the card and out of the memory", async () => {
    const s = setup({ [A]: ics({ a1: START + DAY }), [B]: ics({ b1: START + DAY }) });
    s.service.start([a, b], STYLE);
    await settle();
    s.service.forget(a.id);
    expect(titles(s.cards.at(-1))).toEqual(["b1"]);
    s.service.forget(b.id);
    expect(s.cards).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(s.requested).toHaveLength(2);
    s.service.stop();
    s.service.forget(a.id);
    s.service.start([a], STYLE);
    await settle();
    expect(s.requested).toHaveLength(3);
    s.service.stop();
  });

  it("reads a calendar anew that was deleted while the card was off", async () => {
    const s = setup({ [A]: ics({ a1: START + DAY }) });
    s.service.start([a], STYLE);
    await settle();
    s.service.stop();
    s.service.forget(a.id);
    s.service.start([a], STYLE);
    await settle();
    expect(s.requested).toHaveLength(2);
    s.service.stop();
  });

  it("takes the deleted calendar, wherever it stands in the list", async () => {
    const s = setup({ [A]: ics({ a1: START + DAY }), [B]: ics({ b1: START + DAY }) });
    s.service.start([a, b], STYLE);
    await settle();
    s.service.forget(b.id);
    expect(titles(s.cards.at(-1))).toEqual(["a1"]);
    s.service.stop();
  });

  it("ignores the answer that is still on its way, also a failure", async () => {
    for (const answer of [ics({ a1: START + DAY }), 500]) {
      const s = setup({ [A]: answer, [B]: ics({ b1: START + DAY }) });
      s.service.start([a, b], STYLE);
      s.service.forget(a.id);
      s.service.forget("0".repeat(32));
      await settle();
      expect(titles(s.cards.at(-1))).toEqual(["b1"]);
      expect(s.log.warn).not.toHaveBeenCalled();
      s.service.stop();
    }
  });
});

describe("failures", () => {
  it.each([
    [new Error("offline"), "offline"],
    [429, "rate-limited"],
    [500, "unresponsive"],
    ["<html></html>", "internal"],
    ["x".repeat(8 * 1024 * 1024 + 1), "internal"],
  ])("explains a calendar that was never read (%#)", async (answer, code) => {
    const s = setup({ [A]: answer });
    s.service.start([a], STYLE);
    await settle();
    expect(reason(s.cards.at(-1))).toBe(code);
    expect(s.log.warn).toHaveBeenCalledTimes(1);
    expect(s.log.warn.mock.calls[0]?.[0]).not.toMatch(/KEY|example|Calendar a/);
    s.service.stop();
  });

  it("explains a stored calendar that is gone, and a bug", async () => {
    const s = setup({}, { [a.id]: null });
    s.service.start([a], STYLE);
    await settle();
    expect(reason(s.cards.at(-1))).toBe("no-credential");
    s.service.stop();
    s.load.mockRejectedValue(new TypeError(A));
    s.service.start([a], STYLE);
    await settle();
    expect(reason(s.cards.at(-1))).toBe("internal");
    expect(s.log.warn.mock.calls.join()).not.toContain("KEY");
    s.service.stop();
  });

  it("logs a bug by its name only: its message may quote what is secret", async () => {
    const s = setup({});
    s.load.mockRejectedValue(new TypeError("private words"));
    s.service.start([a], STYLE);
    await settle();
    expect(s.log.warn.mock.calls.join()).toContain("TypeError");
    expect(s.log.warn.mock.calls.join()).not.toContain("private words");
    s.service.stop();
  });

  it("says that nothing is planned only when every calendar was read", async () => {
    const s = setup({ [A]: ics({}), [B]: 500 });
    s.service.start([a, b], STYLE);
    await settle();
    expect(reason(s.cards.at(-1))).toBe("unresponsive");
    s.answers.set(B, ics({}));
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    expect(reason(s.cards.at(-1))).toBe("idle");
    s.service.stop();
  });

  it("marks the card when one of several calendars could not be read", async () => {
    const s = setup({ [A]: ics({ a1: START + DAY }), [B]: 500 });
    s.service.start([a, b], STYLE);
    await settle();
    expect(shown(s.cards.at(-1)).stale).toBe(true);
    s.service.stop();
  });

  it("keeps the events of a failing calendar, marks them after a while and recovers", async () => {
    const s = setup({ [A]: ics({ a1: START + 5 * DAY }) });
    s.service.start([a], STYLE);
    await settle();
    s.answers.set(A, new Error("offline"));
    await vi.advanceTimersByTimeAsync(CALENDAR_POLL_INTERVAL_MS);
    expect(shown(s.cards.at(-1)).stale).toBe(false);
    expect(STALE_AFTER_FAILURES).toBe(2);
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    expect(shown(s.cards.at(-1))).toMatchObject({ stale: true, events: [{ title: "a1" }] });
    s.answers.set(A, ics({ a1: START + 5 * DAY }));
    await vi.advanceTimersByTimeAsync(2 * RETRY_BASE_MS);
    expect(shown(s.cards.at(-1)).stale).toBe(false);
    expect(s.log.warn).toHaveBeenCalledTimes(1);
    expect(s.log.notice).toHaveBeenCalledTimes(1);
    s.service.stop();
  });

  it("asks less and less often, and much later after HTTP 429", async () => {
    const s = setup({ [A]: 500, [B]: 429 });
    s.service.start([a, b], STYLE);
    await vi.advanceTimersByTimeAsync(RATE_LIMIT_DELAY_MS - 1);
    expect(s.requested.filter((url) => url === B)).toHaveLength(1);
    // 0:00, 0:30, 1:30, 3:30, 7:30, 15:30, then every 15 minutes: 30:30, 45:30.
    expect(s.requested.filter((url) => url === A)).toHaveLength(8);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requested.filter((url) => url === B)).toHaveLength(2);
    s.service.stop();
  });
});

describe("refreshSoon", () => {
  it("shows the new day at once and asks the addresses shortly, not the files", async () => {
    const s = setup(
      { [A]: ics({ a1: START + 9 * DAY }) },
      { [file.id]: { kind: "file", content: ics({ f1: START + DAY }) } },
    );
    s.service.refreshSoon();
    s.service.start([a, file], STYLE);
    await settle();
    vi.setSystemTime(START + 3 * DAY);
    s.service.refreshSoon();
    expect(shown(s.cards.at(-1)).today).toBe("2026-12-28");
    expect(titles(s.cards.at(-1))).toEqual(["a1"]);
    // The card is renewed by one timer, however often it was published: the other one asks the address.
    expect(vi.getTimerCount()).toBe(2);
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS);
    expect(s.requested).toHaveLength(2);
    expect(s.load.mock.calls.filter(([id]) => id === file.id)).toHaveLength(1);
    s.service.stop();
  });
});

describe("the log over several runs", () => {
  it("names a failure once while the calendar keeps its place", async () => {
    const s = setup({ [A]: 500, [B]: 500 });
    for (const list of [[a], [a], [b]]) {
      s.service.start(list, STYLE);
      await settle();
      s.service.stop();
    }
    expect(s.log.warn).toHaveBeenCalledTimes(2);
  });

  it("names a calendar by its place in the list", async () => {
    const s = setup({ [A]: ics({}), [B]: 500 });
    s.service.start([a, b], STYLE);
    await settle();
    expect(s.log.warn.mock.calls.join()).toMatch(/^Calendar 2\b/);
    s.service.stop();
  });
});
