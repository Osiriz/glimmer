import { describe, expect, it } from "vitest";
import { arcPath } from "../../sourcekit/roundShapes";
import type { CalendarAgenda, CalendarEvent } from "./model";
import {
  agendaView,
  badgeDate,
  buildRoundCalendar,
  listHeight,
  listLayout,
  ROW_HEIGHT,
  whenText,
} from "./view";

const TODAY = "2026-12-25";

// An event of one whole day.
function event(startDay: string, rest: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    title: "Paper bin",
    location: "",
    calendar: "Waste",
    startDay,
    endDay: startDay,
    startTime: null,
    endTime: null,
    running: false,
    ...rest,
  };
}

function view(events: CalendarEvent[], calendars = 1) {
  const agenda: CalendarAgenda = { kind: "agenda", today: TODAY, calendars, events, stale: false };
  const result = agendaView(agenda);
  if (result === null) throw new Error("expected a view");
  return result;
}

const digits = (item: CalendarEvent, long: boolean) => whenText(item, TODAY, long).match(/\d+/g) ?? [];
const label = (item: CalendarEvent) => view([item]).hero.label;

const sameDay = event("2026-12-28", { startTime: "09:30", endTime: "10:15" });
const overnight = event("2026-12-31", { endDay: "2027-01-01", startTime: "22:00", endTime: "03:00" });
const trip = event("2026-12-28", { endDay: "2027-01-03", startTime: "08:00", endTime: "18:00" });

describe("badgeDate", () => {
  it("names weekday, day and month without a leading zero", () => {
    expect(badgeDate(TODAY)).toBe("FRI 25 DEC");
    expect(badgeDate("2027-01-03")).toBe("SUN 3 JAN");
  });
});

describe("the names of days and months", () => {
  it("are the English ones", () => {
    const english = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short" });
    for (let index = 0; index < 12; index += 1) {
      const date = new Date(Date.UTC(2026, index, index + 1));
      const parts = Object.fromEntries(english.formatToParts(date).map(({ type, value }) => [type, value]));
      const expected = `${parts["weekday"]} ${index + 1} ${parts["month"]}`.toUpperCase();
      expect(badgeDate(date.toISOString().slice(0, 10))).toBe(expected);
    }
  });
});

describe("whenText", () => {
  it("gives the end of a coming event only where there is room", () => {
    expect(digits(sameDay, true)).toEqual(["09", "30", "10", "15"]);
    expect(digits(sameDay, false)).toEqual(["09", "30"]);
  });

  it("gives an event over midnight its end time and a longer one its last day", () => {
    expect(digits(overnight, true)).toEqual(["22", "00", "03", "00"]);
    expect(digits(trip, true)).toEqual(["08", "00", "3"]);
    expect(digits(trip, false)).toEqual(["08", "00"]);
  });

  it("leaves out an end that says nothing", () => {
    expect(digits({ ...sameDay, endTime: "09:30" }, true)).toEqual(["09", "30"]);
    expect(digits({ ...sameDay, endTime: null }, true)).toEqual(["09", "30"]);
  });

  it("gives a running event the end that is left: its time today, else its last day", () => {
    const today = event(TODAY, { startTime: "09:00", endTime: "17:00", running: true });
    expect(digits(today, false)).toEqual(["17", "00"]);
    expect(digits({ ...trip, startDay: "2026-12-24", running: true }, true)).toEqual(["3"]);
    // Without an end time only the day is known, and today needs no date.
    expect(digits({ ...today, endTime: null }, true)).toEqual([]);
  });

  it("gives an event until the next day its last day, unless it only goes over midnight", () => {
    expect(digits(overnight, true)).toHaveLength(4);
    for (const endTime of ["09:00", "17:00"]) {
      const conference = { ...overnight, startTime: "09:00", endTime };
      expect(digits(conference, true)).toEqual(["09", "00", "1"]);
    }
  });

  it("writes the start alone when there is no end", () => {
    expect(whenText({ ...sameDay, endTime: null }, TODAY, true)).toBe("09:30");
    const running = event(TODAY, { startTime: "09:00", running: true });
    expect(whenText(running, TODAY, false)).toBe(
      whenText(event("2026-12-23", { endDay: TODAY, running: true }), TODAY, false),
    );
  });

  it("gives an event of several days its last day although it ends earlier in the day", () => {
    expect(digits({ ...trip, endTime: "06:00" }, true)).toEqual(["08", "00", "3"]);
  });

  it("gives whole days their last day when there are several", () => {
    expect(digits(event("2026-12-28"), true)).toEqual([]);
    expect(digits(event("2026-12-28", { endDay: "2027-01-02" }), true)).toEqual(["2"]);
    const last = event("2026-12-23", { endDay: TODAY, running: true });
    expect(digits(last, true)).toEqual([]);
    expect(whenText(last, TODAY, true)).not.toBe(whenText(event(TODAY), TODAY, true));
  });
});

describe("buildRoundCalendar", () => {
  it("handles an empty agenda and skips an event whose day range is reversed", () => {
    const empty = buildRoundCalendar({
      kind: "agenda",
      today: "2026-06-17",
      calendars: 1,
      events: [],
      stale: false,
    });
    expect(empty).toMatchObject({ title: "", when: "", rows: [], label: "NO UPCOMING EVENTS" });
    const reversed = buildRoundCalendar({
      kind: "agenda",
      today: "2026-06-17",
      calendars: 1,
      events: [event("2026-07-02", { endDay: "2026-06-15" })],
      stale: false,
    });
    expect(reversed.days.some(({ hasEvent }) => hasEvent)).toBe(false);
  });

  it("applies Gregorian century leap-year rules and the fallback for an out-of-range month", () => {
    const february = (today: string) =>
      buildRoundCalendar({ kind: "agenda", today, calendars: 1, events: [event(today)], stale: false }).days;
    expect(february("2100-02-10")).toHaveLength(28);
    expect(february("2000-02-10")).toHaveLength(29);
    expect(february("2026-02-10")).toHaveLength(28);
    expect(
      buildRoundCalendar({
        kind: "agenda",
        today: "2026-13-10",
        calendars: 1,
        events: [event("2026-13-10")],
        stale: false,
      }).days,
    ).toHaveLength(30);
  });

  it("marks every February day for an event spanning the whole month in a leap year", () => {
    const agenda: CalendarAgenda = {
      kind: "agenda",
      today: "2024-02-15",
      calendars: 1,
      events: [event("2024-01-28", { endDay: "2024-03-03", running: true })],
      stale: false,
    };
    const result = buildRoundCalendar(agenda);
    expect(result.days).toHaveLength(29);
    expect(result.days.every(({ hasEvent }) => hasEvent)).toBe(true);
    expect(result.days[14]).toMatchObject({ day: 15, today: true, past: false, stroke: { width: 20 } });
    expect(result.label).toBe("NOW");
  });

  it("formats coming and running rows, replacing empty event titles", () => {
    const agenda: CalendarAgenda = {
      kind: "agenda",
      today: "2026-06-17",
      calendars: 1,
      events: [
        event("2026-06-18"),
        event("2026-06-19", { title: "", startTime: "12:30" }),
        event("2026-06-15", { endDay: "2026-06-20", running: true }),
      ],
      stale: false,
    };
    expect(buildRoundCalendar(agenda).rows).toMatchObject([
      { weekday: "FRI", title: "(No title)", when: "12:30" },
      { weekday: "WED", title: "Paper bin", when: "until 20 Jun" },
    ]);
  });

  it("marks events of the next month on the days that have passed", () => {
    const { days } = buildRoundCalendar({
      kind: "agenda",
      today: "2026-12-31",
      calendars: 1,
      events: [event("2027-01-02"), event("2027-02-05")],
      stale: false,
    });
    expect(days.filter(({ hasEvent }) => hasEvent).map(({ day }) => day)).toEqual([2]);
    expect(days[1]).toMatchObject({ past: false, stroke: { color: "var(--accent)" } });
  });

  it("marks an event's days in the month using ISO dates without crossing into adjacent months", () => {
    const agenda: CalendarAgenda = {
      kind: "agenda",
      today: "2026-06-17",
      calendars: 1,
      events: [event("2026-05-29", { endDay: "2026-07-02", running: true })],
      stale: true,
    };
    const result = buildRoundCalendar(agenda);
    expect(result.days).toHaveLength(30);
    expect(result.days.every(({ hasEvent }) => hasEvent)).toBe(true);
    expect(result.stale).toBe(true);
    expect(result.days[0]?.stroke.d).toContain("M");
  });
});

describe("agendaView", () => {
  it("has nothing to show without an event", () => {
    expect(agendaView({ kind: "agenda", today: TODAY, calendars: 1, events: [], stale: false })).toBeNull();
  });

  it("takes the first event large and the others as rows", () => {
    const { date, hero, rows } = view([event("2026-12-26", { title: "A" }), sameDay, trip]);
    expect(date).toBe(badgeDate(TODAY));
    expect(hero.title).toBe("A");
    expect(rows.map(({ day }) => day)).toEqual(["28", "28"]);
  });

  it("has room for the end of an event on the large panel only", () => {
    const { hero, rows } = view([sameDay, sameDay]);
    expect([hero.when, rows[0]?.when]).toEqual([
      whenText(sameDay, TODAY, true),
      whenText(sameDay, TODAY, false),
    ]);
  });

  it("names the day of the large event relative to today, and by its date later", () => {
    const labels = [event(TODAY), event("2026-12-26"), event("2026-12-27")].map(label);
    expect(new Set(labels).size).toBe(3);
    expect(labels.map((text) => /\d/.test(text))).toEqual([false, false, true]);
    expect(label(event("2027-01-04"))).toContain("4 JAN");
  });

  it("tells a running event from one that takes the whole of today", () => {
    const whole = label(event(TODAY, { running: true }));
    const timed = label(event(TODAY, { startTime: "09:00", endTime: "17:00", running: true }));
    const several = label(event("2026-12-23", { endDay: "2026-12-27", running: true }));
    expect(whole).toBe(label(event(TODAY)));
    expect(timed).toBe(several);
    expect(timed).not.toBe(whole);
  });

  it("puts a running event of a row on today, not on the day it began", () => {
    const running = event("2026-12-23", { endDay: "2026-12-27", running: true });
    expect(view([event(TODAY), running]).rows[0]).toMatchObject({ day: "25", near: true });
  });

  it("writes the weekday above the days of a week and the month above later ones", () => {
    const days = ["2026-12-31", "2027-01-01", "2027-01-02"];
    const { rows } = view([event(TODAY), ...days.map((day) => event(day))]);
    expect(rows.map(({ above, day }) => [above, day])).toEqual([
      ["THU", "31"],
      ["JAN", "1"],
      ["JAN", "2"],
    ]);
  });

  it("marks what is running, today or tomorrow", () => {
    const { hero, rows } = view([event(TODAY), event("2026-12-26"), event("2026-12-27")]);
    expect([hero, ...rows].map(({ near }) => near)).toEqual([true, true, false]);
  });

  it("names the calendar only when there are several", () => {
    const item = event(TODAY, { location: "Berlin" });
    expect(view([item], 1).hero.meta).toBe("Berlin");
    expect(view([item], 2).hero.meta).toMatch(/^Waste.*Berlin$/);
    expect(view([event(TODAY)], 1).hero.meta).toBe("");
    expect(view([event(TODAY)], 2).hero.meta).toBe("Waste");
  });

  it("never leaves the title empty", () => {
    expect(view([event(TODAY, { title: "  " })]).hero.title.trim()).not.toBe("");
  });
});

describe("listLayout", () => {
  it("shows as many whole rows as the 3.5 inch holds, at the normal size", () => {
    expect(listLayout(296, 277, 6, 29)).toEqual({ columns: 1, rows: 5, shown: 5, span: 1, scale: 1 });
  });

  it("writes few events larger, but not wider than the column carries", () => {
    expect(listLayout(500, 277, 6, 2).scale).toBe(2);
    expect(listLayout(296, 277, 6, 2).scale).toBe(1.2);
  });

  it("opens columns for more events and on a very wide list", () => {
    expect(listLayout(800, 260, 6, 29)).toEqual({ columns: 3, rows: 5, shown: 15, span: 1, scale: 1 });
    expect(listLayout(1000, 340, 6, 2).columns).toBe(2);
    expect(listLayout(1000, 340, 6, 1)).toMatchObject({ columns: 1, rows: 1, shown: 1, span: 1 });
  });

  it("lets the first event cover the columns an incomplete grid would leave empty", () => {
    const { columns, rows, shown, span } = listLayout(1000, 340, 6, 5);
    expect(columns).toBeGreaterThan(1);
    expect(shown).toBe(5);
    expect(shown + span - 1).toBe(columns * rows);
  });

  it("keeps one row in a list that is too small for any", () => {
    expect(listLayout(0, 0, 6, 4)).toEqual({ columns: 1, rows: 1, shown: 1, span: 1, scale: 1 });
  });

  it("never needs more height or width than there is", () => {
    for (const width of [250, 296, 376, 700, 1100]) {
      for (const height of [60, 200, 277, 900]) {
        for (let count = 1; count < 30; count++) {
          const { columns, rows, shown, scale, span } = listLayout(width, height, 6, count);
          expect(rows * ROW_HEIGHT * scale + (rows - 1) * 6).toBeLessThanOrEqual(height);
          expect(columns * 236 * scale + (columns - 1) * 6).toBeLessThanOrEqual(width);
          expect(shown + span - 1).toBe(rows * columns);
        }
      }
    }
  });
});

describe("listHeight", () => {
  const layout = { columns: 1, rows: 4, shown: 4, span: 1, scale: 1 };

  it("gives the rows a little more than their text and the large panel the rest", () => {
    expect(listHeight(layout, 380, 300, 6)).toBe(4 * ROW_HEIGHT * 1.25 + 18);
  });

  it("counts the rows at the size of their text", () => {
    expect(listHeight({ ...layout, rows: 2, scale: 2 }, 380, 300, 6)).toBe(2 * ROW_HEIGHT * 2 * 1.25 + 6);
  });

  it("stays below the room it may take", () => {
    expect(listHeight(layout, 380, 200, 6)).toBe(200);
  });

  it("grows with a long display, but not without limit", () => {
    expect(listHeight(layout, 500, 400, 6)).toBe(300);
    expect(listHeight(layout, 1200, 900, 6)).toBe(4 * ROW_HEIGHT * 1.9 + 18);
  });
});

const round = (events: CalendarEvent[], today = "2026-06-17") =>
  buildRoundCalendar({ kind: "agenda", today, calendars: 1, events, stale: false });
const marked = (events: CalendarEvent[]) =>
  round(events)
    .days.filter(({ hasEvent }) => hasEvent)
    .map(({ day }) => day);

describe("the round month ring", () => {
  it("marks the days of an event and no others", () => {
    expect(marked([event("2026-06-20")])).toEqual([20]);
    expect(marked([event("2026-06-18", { endDay: "2026-06-19" })])).toEqual([18, 19]);
    // The same day of the next month is not today.
    expect(marked([event("2026-07-17")])).toEqual([]);
  });

  it("draws every day in the middle of its slice, coloured by what it is", () => {
    const { days } = round([event("2026-06-20")]);
    expect(days[0]?.stroke.d).toBe(arcPath(222, 3.5, 8.5));
    expect(days[29]?.stroke.d).toBe(arcPath(222, 351.5, 356.5));
    expect([days[0], days[16], days[19], days[24]].map((day) => [day?.past, day?.stroke.color])).toEqual([
      [true, "var(--round-day-past)"],
      [false, "var(--on-surface)"],
      [false, "var(--accent)"],
      [false, "var(--round-day-future)"],
    ]);
  });

  it("shows two further events with their start, and never an empty title", () => {
    const timed = event("2026-06-19", { title: "  ", startTime: "12:30", endTime: "13:00" });
    const { rows } = round([event("2026-06-18"), timed, event("2026-06-20"), event("2026-06-21")]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ title: "(No title)", when: "12:30" });
  });
});

describe("the limits of listLayout", () => {
  it("counts the gap beside the last column", () => {
    expect(listLayout(478, 277, 6, 29).columns).toBe(2);
  });

  it("opens no column a narrow list does not need", () => {
    expect(listLayout(600, 130, 6, 2)).toEqual({ columns: 1, rows: 2, shown: 2, span: 1, scale: 1.2 });
  });

  it("takes a text size that fits exactly", () => {
    expect(listLayout(472, 277, 6, 1).scale).toBe(2);
    expect(listLayout(500, 90, 6, 1).scale).toBe(2);
  });
});
