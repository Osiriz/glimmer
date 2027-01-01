import { describe, expect, it } from "vitest";
import type { Occurrence } from "../ics/types";
import { CALENDAR_MAX_ENTRIES, CalendarAgendaSchema } from "../model";
import { buildAgenda, localClock } from "./agenda";
import type { AgendaItem } from "./agenda";

const ZONE = "Europe/Berlin";
// 25 December 2026, 10:00 in Berlin.
const NOW = Date.UTC(2026, 11, 25, 9);
const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MIDNIGHT = Date.UTC(2026, 11, 24, 23);
const status = { calendars: 2, stale: false };

function item(start: number, end: number, more: Partial<Occurrence> = {}, calendar = "Home"): AgendaItem {
  return { calendar, occurrence: { title: "A", location: "", allDay: false, start, end, ...more } };
}
function agenda(items: AgendaItem[], now = NOW, zone = ZONE) {
  const { body, changesIn } = buildAgenda(items, now, zone, status);
  return { events: body === null ? [] : CalendarAgendaSchema.parse(body).events, body, changesIn };
}

const running = (start: number, end: number) => agenda([item(start, end)]).events[0]?.running;

describe("localClock", () => {
  it("reads the day and the time of a zone; midnight is 00:00", () => {
    expect(localClock(ZONE)(MIDNIGHT)).toEqual({ day: "2026-12-25", time: "00:00" });
    expect(localClock("America/New_York")(MIDNIGHT)).toMatchObject({ day: "2026-12-24", time: "18:00" });
  });

  it("keeps four digits for the year of a broken event", () => {
    for (const ms of [-8e15, 8e15, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY]) {
      expect(localClock(ZONE)(ms).day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
});

describe("buildAgenda", () => {
  it("has no body without an event and changes at midnight", () => {
    expect(agenda([])).toEqual({ events: [], body: null, changesIn: 14 * HOUR });
  });

  it("puts the events of all calendars in order, whole days first", () => {
    const { events, body } = agenda([
      item(MIDNIGHT + DAY, MIDNIGHT + DAY + HOUR, { title: "night" }),
      item(NOW + 2 * HOUR, NOW + 3 * HOUR, { title: "b" }, "Work"),
      item(NOW + 2 * HOUR, NOW + 3 * HOUR, { title: "a" }),
      item(NOW + 2 * HOUR, NOW + 3 * HOUR, { title: "a" }, "Work"),
      item(MIDNIGHT + DAY, MIDNIGHT + 2 * DAY, { title: "bins", allDay: true }),
    ]);
    expect(events.map(({ title }) => title)).toEqual(["a", "a", "b", "bins", "night"]);
    expect(events.map(({ calendar }) => calendar)).toEqual(["Home", "Work", "Work", "Home", "Home"]);
    expect(body).toMatchObject({ today: "2026-12-25", calendars: 2, stale: false });
  });

  it("gives an event of whole days no times and its last day, not the day after", () => {
    const { events } = agenda([
      item(MIDNIGHT, MIDNIGHT + DAY, { allDay: true }),
      item(MIDNIGHT + DAY, MIDNIGHT + 4 * DAY, { allDay: true }),
    ]);
    expect(events[0]).toMatchObject({
      startDay: "2026-12-25",
      endDay: "2026-12-25",
      startTime: null,
      endTime: null,
    });
    expect(events[0]?.running).toBe(true);
    expect(events[1]).toMatchObject({ startDay: "2026-12-26", endDay: "2026-12-28", running: false });
  });

  it("shows today and tomorrow before whole days that began earlier", () => {
    const whole = { allDay: true };
    const { events } = agenda(
      [
        item(MIDNIGHT - 3 * DAY, MIDNIGHT + 9 * DAY, { ...whole, title: "holidays" }),
        item(MIDNIGHT + 2 * DAY, MIDNIGHT + 3 * DAY, { ...whole, title: "in two days" }),
        item(MIDNIGHT + DAY, MIDNIGHT + 2 * DAY, { ...whole, title: "tomorrow" }),
        item(MIDNIGHT, MIDNIGHT + 2 * DAY, { ...whole, title: "since today" }),
      ],
      NOW + 1,
    );
    expect(events.map(({ title }) => title)).toEqual(["since today", "tomorrow", "holidays", "in two days"]);
  });

  it.each([
    ["25 hours", Date.UTC(2026, 9, 24, 22), 25],
    ["23 hours", Date.UTC(2026, 2, 28, 23), 23],
  ])("knows where a day of %s begins and ends", (_name, midnight, hours) => {
    const now = midnight + 12 * HOUR;
    const next = midnight + hours * HOUR;
    const whole = { allDay: true };
    const { events, changesIn } = agenda(
      [
        item(midnight - DAY, next + 5 * DAY, { ...whole, title: "holidays" }),
        item(next, next + DAY, { ...whole, title: "tomorrow" }),
        item(midnight, next, { ...whole, title: "today" }),
      ],
      now,
    );
    expect(events.map(({ title }) => title)).toEqual(["today", "tomorrow", "holidays"]);
    expect(changesIn).toBe(next - now);
  });

  it("ends an event at midnight on its own day", () => {
    const { events } = agenda([item(MIDNIGHT + 22 * HOUR, MIDNIGHT + DAY)]);
    expect(events[0]).toMatchObject({ endDay: "2026-12-25", startTime: "22:00", endTime: "00:00" });
  });

  it("shows an event without a length on the day of its beginning, also at midnight", () => {
    const { events } = agenda([item(MIDNIGHT + DAY, MIDNIGHT + DAY)]);
    expect(events[0]).toMatchObject({ startDay: "2026-12-26", endDay: "2026-12-26", startTime: "00:00" });
  });

  it("runs from the beginning to right before the end", () => {
    expect(running(NOW, NOW + HOUR)).toBe(true);
    expect(running(NOW - HOUR, NOW)).toBe(false);
    expect(running(NOW + 1, NOW + HOUR)).toBe(false);
  });

  it("changes at the next beginning, end or midnight", () => {
    expect(agenda([item(NOW + 5 * MINUTE, NOW + HOUR)]).changesIn).toBe(5 * MINUTE);
    expect(agenda([item(NOW - HOUR, NOW + 7 * MINUTE)]).changesIn).toBe(7 * MINUTE);
    expect(agenda([item(NOW + 5 * DAY, NOW + 6 * DAY)]).changesIn).toBe(14 * HOUR);
    // What happens right now is on the card already.
    expect(agenda([item(NOW, NOW + 7 * MINUTE)]).changesIn).toBe(7 * MINUTE);
  });

  it("limits the events and survives one without an end", () => {
    const many = Array.from({ length: CALENDAR_MAX_ENTRIES + 5 }, (_, index) =>
      item(NOW + index * HOUR, NOW + index * HOUR + 1, { title: String(index) }),
    );
    expect(agenda(many).events).toHaveLength(CALENDAR_MAX_ENTRIES);
    expect(agenda([item(-8e15, 8e15)]).events).toHaveLength(1);
  });
});
