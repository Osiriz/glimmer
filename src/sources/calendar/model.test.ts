import { describe, expect, it } from "vitest";
import {
  CALENDAR_MAX,
  CalendarAddedSchema,
  CalendarCardSchema,
  CalendarIdSchema,
  CalendarListSchema,
  CALENDAR_URL_MAX_LENGTH,
  normalizeCalendarUrl,
} from "./model";
import { CalendarParseError } from "./ics/types";
import { calendarSource } from "./source";
import { calendarSettings } from "./settings";
import { calendarIpc } from "./ipc";

const id = (digit: string): string => digit.repeat(32);
const entry = (digit: string) => ({ id: id(digit), kind: "url", name: `Calendar ${digit}` });

const card = (events: unknown[]) => ({
  style: { hue: 0, hue2: 1, theme: "dark" },
  body: { kind: "agenda", today: "2026-12-25", calendars: 1, stale: false, events },
});

/** An address as long as one may be. */
const LONGEST = "https://example.org/".padEnd(CALENDAR_URL_MAX_LENGTH, "a");

describe("normalizeCalendarUrl", () => {
  it.each([
    ["https://example.org/a.ics", "https://example.org/a.ics"],
    ["  http://192.168.1.2/a.ics#part ", "http://192.168.1.2/a.ics"],
    ["webcal://example.org/a.ics", "https://example.org/a.ics"],
    ["WEBCALS://example.org/a.ics?key=1", "https://example.org/a.ics?key=1"],
    // Only at the start it is the kind of the address.
    ["https://example.org/?of=webcal://b", "https://example.org/?of=webcal://b"],
    // As long as an address may be.
    [LONGEST, LONGEST],
  ])("takes %s", (typed, url) => expect(normalizeCalendarUrl(typed)).toBe(url));

  it.each([
    "",
    "example.org/a.ics",
    "https://",
    "ftp://example.org/a.ics",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "webcal:example.org",
    "https://user@example.org/a.ics",
    "https://:secret@example.org/a.ics",
    "https://example.org/a b.ics",
    `https://example.org/${"a".repeat(2048)}`,
    // Too long as typed, although the end would be cut off.
    `${LONGEST}#part`,
    // Short enough as typed, too long once it is encoded.
    `https://example.org/${"ä".repeat(1000)}`,
  ])("refuses %s", (typed) => expect(normalizeCalendarUrl(typed)).toBeNull());
});

describe("CalendarIdSchema", () => {
  it("takes nothing that could leave the data folder", () => {
    expect(CalendarIdSchema.safeParse(id("a")).success).toBe(true);
    for (const bad of [
      "",
      "../secret",
      id("A"),
      id("g"),
      `${id("a")}\n`,
      `${id("a")}a`,
      `../${"a".repeat(29)}`,
    ]) {
      expect(CalendarIdSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe("CalendarListSchema", () => {
  it("keeps the order and drops an id that is listed twice", () => {
    expect(CalendarListSchema.parse([entry("b"), entry("a"), entry("b")]).map((item) => item.id)).toEqual([
      id("b"),
      id("a"),
    ]);
  });

  it("has room for a limited number", () => {
    const list = Array.from({ length: CALENDAR_MAX + 1 }, (_, index) => entry(String(index)));
    expect(CalendarListSchema.safeParse(list).success).toBe(false);
    expect(CalendarListSchema.safeParse(list.slice(1)).success).toBe(true);
  });

  it("drops what does not belong into the settings (an address must not get there)", () => {
    const [saved] = CalendarListSchema.parse([{ ...entry("a"), url: "https://example.org/key" }]);
    expect(saved).toEqual(entry("a"));
  });
});

describe("the answer and the card", () => {
  it("tells an added calendar from a refused one", () => {
    expect(CalendarAddedSchema.safeParse({ ok: true, entry: entry("a"), upcoming: 0 }).success).toBe(true);
    expect(CalendarAddedSchema.safeParse({ ok: false, reason: "full" }).success).toBe(true);
    expect(CalendarAddedSchema.safeParse({ ok: false, reason: "other" }).success).toBe(false);
  });

  it("refuses an agenda without an event or with a day that is none", () => {
    const event = {
      title: "A",
      location: "",
      calendar: "C",
      startDay: "2026-12-25",
      endDay: "2026-12-25",
      startTime: null,
      endTime: null,
      running: true,
    };
    expect(CalendarCardSchema.safeParse(card([event])).success).toBe(true);
    expect(CalendarCardSchema.safeParse(card([])).success).toBe(false);
    expect(CalendarCardSchema.safeParse(card([{ ...event, startDay: "25.12.2026" }])).success).toBe(false);
    expect(CalendarCardSchema.safeParse(card([{ ...event, startTime: "9:30" }])).success).toBe(false);
    for (const bad of [
      { startDay: "+2026-12-25" },
      { startDay: "2026-12-25T10" },
      { startTime: "109:30" },
      { startTime: "09:300" },
    ]) {
      expect(CalendarCardSchema.safeParse(card([{ ...event, ...bad }])).success).toBe(false);
    }
  });

  it("names why a text is no calendar", () => {
    expect(new CalendarParseError("too-many-events").kind).toBe("too-many-events");
  });
});

describe("the source", () => {
  it("is set up as soon as a calendar is in the list", () => {
    const { ready, settingKeys, secret } = calendarSource;
    expect(ready({ calendarList: [] } as never)).toBe(false);
    expect(ready({ calendarList: [entry("a")] } as never)).toBe(true);
    expect([...settingKeys].toSorted()).toEqual(Object.keys(calendarSettings).toSorted());
    expect(secret).toBeNull();
  });

  it("starts only with a calendar and valid colours", () => {
    const start = calendarIpc["calendar:start"];
    expect(start.safeParse([[entry("a")], 0, 255, "light"]).success).toBe(true);
    expect(start.safeParse([[], 0, 255, "light"]).success).toBe(false);
    expect(start.safeParse([[entry("a")], 0, 256, "light"]).success).toBe(false);
    expect(start.safeParse([[{ ...entry("a"), id: "../x" }], 0, 0, "light"]).success).toBe(false);
  });
});
