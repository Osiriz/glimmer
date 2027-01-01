import { describe, expect, it } from "vitest";
import { decodeCalendarBytes, parseCalendar, upcomingEvents } from "./calendar";
import type { CalendarRange } from "./calendar";
import { DAY_MS } from "./days";

const HOUR = 3_600_000;
const calendar = (...lines: string[]): string =>
  ["BEGIN:VCALENDAR", ...lines, "END:VCALENDAR", ""].join("\r\n");
const event = (...lines: string[]): string[] => ["BEGIN:VEVENT", ...lines, "END:VEVENT"];

// Everything in 2026 as seen from Berlin, unless a test says otherwise.
const YEAR: CalendarRange = {
  from: Date.UTC(2025, 11, 31, 23),
  to: Date.UTC(2026, 11, 31, 23),
  zone: "Europe/Berlin",
  limit: 1000,
};

const expand = (lines: string[], range: Partial<CalendarRange> = {}) =>
  upcomingEvents(parseCalendar(calendar(...lines)), { ...YEAR, ...range });
// Begin and end as UTC, "2026-03-29T01:00/2026-03-29T02:00".
const spans = (lines: string[], range?: Partial<CalendarRange>): string[] =>
  expand(lines, range).map(({ start, end }) =>
    [start, end].map((time) => new Date(time).toISOString().slice(0, 16)).join("/"),
  );
const starts = (lines: string[], range?: Partial<CalendarRange>): string[] =>
  spans(lines, range).map((span) => span.slice(0, 16));
const titles = (lines: string[], range?: Partial<CalendarRange>): string[] =>
  expand(lines, range).map(({ title }) => title);

const at = (from: string, to: string) => ({ from: Date.parse(`${from}Z`), to: Date.parse(`${to}Z`) });

// A series over the change of the clocks on 29 March.
const BERLIN = "DTSTART;TZID=Europe/Berlin:20260327T100000";

const count = (until: string, start = BERLIN): number =>
  expand(event(start, `RRULE:FREQ=DAILY;UNTIL=${until}`)).length;

const left = (...exdates: string[]): string[] =>
  starts(event(BERLIN, "RRULE:FREQ=DAILY;COUNT=4", ...exdates)).map((start) => start.slice(8, 10));

const version = (sequence: string, title: string): string[] =>
  event("UID:v", `SEQUENCE:${sequence}`, "DTSTART:20260105", `SUMMARY:${title}`);

const timed = (work: () => unknown): number => {
  const begun = performance.now();
  work();
  return performance.now() - begun;
};

const dayText = (index: number): string =>
  new Date(Date.UTC(1970, 0, 1) + index * DAY_MS).toISOString().slice(0, 10).replaceAll("-", "");

const place = (location: string): string[] =>
  event("UID:v", "SEQUENCE:1", "DTSTART:20260105T090000Z", "SUMMARY:v", `LOCATION:${location}`);

const numbers = (length: number): string => Array.from({ length }, (_, index) => index).join();
// How often the series "last" takes place.
const lastDates = (lines: string[]): number =>
  titles(lines, { limit: 100_000 }).filter((title) => title === "last").length;

describe("one event", () => {
  it("has a title and a place in plain text", () => {
    const [occurrence] = expand(
      event(
        "DTSTART:20260105T090000Z",
        "SUMMARY:Papier\\, Glas",
        " \\nund Rest",
        "LOCATION:Berlin\\;  Mitte",
      ),
    );
    expect(occurrence).toEqual({
      title: "Papier, Glas und Rest",
      location: "Berlin; Mitte",
      allDay: false,
      start: Date.UTC(2026, 0, 5, 9),
      end: Date.UTC(2026, 0, 5, 9),
    });
    expect(expand(event("DTSTART:20260105"))[0]).toMatchObject({ title: "", location: "", allDay: true });
  });

  it("belongs to the zone it names, to UTC or to the host", () => {
    expect(starts(event("DTSTART;TZID=America/New_York:20260105T090000"))).toEqual(["2026-01-05T14:00"]);
    expect(starts(event("DTSTART:20260105T090000Z"))).toEqual(["2026-01-05T09:00"]);
    expect(starts(event("DTSTART:20260105T090000"))).toEqual(["2026-01-05T08:00"]);
    expect(starts(event("DTSTART:20260105T090000"), { zone: "America/New_York" })).toEqual([
      "2026-01-05T14:00",
    ]);
    expect(starts(event("DTSTART;TZID=Nowhere:20260105T090000"))).toEqual(["2026-01-05T08:00"]);
    expect(starts(event("DTSTART:20260105T090000"), { zone: "no zone" })).toEqual(["2026-01-05T09:00"]);
  });

  it("uses a zone the file describes, wherever the description stands", () => {
    const zone = [
      "BEGIN:VTIMEZONE",
      "TZID:Customized Time Zone",
      "BEGIN:STANDARD",
      "DTSTART:16010101T030000",
      "TZOFFSETFROM:+0300",
      "TZOFFSETTO:+0200",
      "RRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=10",
      "END:STANDARD",
      "BEGIN:DAYLIGHT",
      "DTSTART:19700329T020000",
      "TZOFFSETTO:+0300",
      "RRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=3;UNTIL=20260101T000000Z",
      "RDATE:20260701T000000",
      "END:DAYLIGHT",
      "BEGIN:DAYLIGHT",
      "TZOFFSETTO:+0900",
      "END:DAYLIGHT",
      "BEGIN:DAYLIGHT",
      "DTSTART:19700329T020000",
      "END:DAYLIGHT",
      "END:VTIMEZONE",
    ];
    const events = ["20260601", "20260801", "20261201"].flatMap((day) =>
      event(`DTSTART;TZID="Customized Time Zone":${day}T120000`),
    );
    const expected = ["2026-06-01T10:00", "2026-08-01T09:00", "2026-12-01T10:00"];
    expect(starts([...zone, ...events])).toEqual(expected);
    expect(starts([...events, ...zone])).toEqual(expected);
  });

  it("changes to the offset of a described zone at the time the old offset tells", () => {
    const zone = [
      "BEGIN:VTIMEZONE",
      "TZID:Own",
      "BEGIN:DAYLIGHT",
      "DTSTART:19700101T000000",
      "TZOFFSETTO:+0200",
      "END:DAYLIGHT",
      "BEGIN:STANDARD",
      "DTSTART:20260601T030000",
      "TZOFFSETFROM:+0200",
      "TZOFFSETTO:+0100",
      "END:STANDARD",
      "END:VTIMEZONE",
    ];
    const events = ["0130", "0330"].flatMap((time) => event(`DTSTART;TZID=Own:20260601T${time}00`));
    expect(starts([...zone, ...events])).toEqual(["2026-05-31T23:30", "2026-06-01T02:30"]);
  });

  it("takes whole days, one without a usable end", () => {
    const day = "2026-07-04T22:00/2026-07-05T22:00";
    expect(spans(event("DTSTART;VALUE=DATE:20260705"))).toEqual([day]);
    for (const end of [
      "DTEND:20260706",
      "DTEND:20260705",
      "DTEND:20260101",
      "DURATION:PT5H",
      "DURATION:-P3D",
    ]) {
      expect(spans(event("DTSTART:20260705", end))).toEqual([day]);
    }
    expect(spans(event("DTSTART:20260705", "DTEND:20260708"))).toEqual(["2026-07-04T22:00/2026-07-07T22:00"]);
    expect(spans(event("DTSTART:20260705", "DURATION:P1W"))).toEqual(["2026-07-04T22:00/2026-07-11T22:00"]);
    expect(spans(event("DTSTART:20260705", "DTEND:20260706T120000"))).toEqual([
      "2026-07-04T22:00/2026-07-06T22:00",
    ]);
  });

  it("counts whole days by the calendar when the clocks change", () => {
    const [spring] = expand(event("DTSTART:20260329"));
    const [autumn] = expand(event("DTSTART:20261025"));
    expect(Number(spring?.end) - Number(spring?.start)).toBe(23 * HOUR);
    expect(Number(autumn?.end) - Number(autumn?.start)).toBe(25 * HOUR);
  });

  it("begins a day without a midnight at its first hour", () => {
    // Cairo sets its clocks from 00:00 to 01:00.
    expect(starts(event("DTSTART:20260424"), { zone: "Africa/Cairo" })).toEqual(["2026-04-23T22:00"]);
  });

  it("ends at its DTEND, also in another zone, or after its DURATION, never before it begins", () => {
    const start = "DTSTART;TZID=Europe/Berlin:20260105T100000";
    expect(spans(event(start, "DTEND;TZID=America/New_York:20260105T070000"))).toEqual([
      "2026-01-05T09:00/2026-01-05T12:00",
    ]);
    expect(spans(event(start, "DTEND:20260105T110000"))).toEqual(["2026-01-05T09:00/2026-01-05T10:00"]);
    expect(spans(event(start, "DURATION:PT90M"))).toEqual(["2026-01-05T09:00/2026-01-05T10:30"]);
    expect(spans(event(start, "DTEND:20260104T110000"))).toEqual(["2026-01-05T09:00/2026-01-05T09:00"]);
    expect(spans(event(start, "DTEND;VALUE=DATE:20260106"))).toEqual(["2026-01-05T09:00/2026-01-05T23:00"]);
  });

  it("is left out without a readable beginning or when it is cancelled", () => {
    expect(expand(event("SUMMARY:x"))).toEqual([]);
    expect(expand(event("DTSTART:20260230"))).toEqual([]);
    expect(expand(event("DTSTART:20260105", "STATUS: cancelled"))).toEqual([]);
    expect(expand(event("DTSTART:20260105", "STATUS:TENTATIVE"))).toHaveLength(1);
  });
});

describe("the asked span", () => {
  const meeting = event("DTSTART:20260105T090000Z", "DTEND:20260105T100000Z");
  const reminder = event("DTSTART:20260105T090000Z");

  it("has what ends after its beginning and begins before its end", () => {
    expect(expand(meeting, at("2026-01-05T09:59", "2026-01-06T00:00"))).toHaveLength(1);
    expect(expand(meeting, at("2026-01-05T10:00", "2026-01-06T00:00"))).toHaveLength(0);
    expect(expand(meeting, at("2026-01-01T00:00", "2026-01-05T09:00"))).toHaveLength(0);
    expect(expand(meeting, at("2026-01-01T00:00", "2026-01-05T09:01"))).toHaveLength(1);
  });

  it("has an event without a length from its beginning on", () => {
    expect(expand(reminder, at("2026-01-05T09:00", "2026-01-06T00:00"))).toHaveLength(1);
    expect(expand(reminder, at("2026-01-05T09:01", "2026-01-06T00:00"))).toHaveLength(0);
  });

  it("has a long event that began before it, however its length is written", () => {
    for (const length of ["DURATION:PT240H", "DURATION:P10D", "DTEND:20260115T090000Z"]) {
      const long = event("DTSTART:20260105T090000Z", length);
      expect(expand(long, at("2026-01-14T00:00", "2026-01-16T00:00")), length).toHaveLength(1);
      expect(expand(long, at("2026-01-15T09:00", "2026-01-16T00:00")), length).toHaveLength(0);
    }
  });

  it("has a repetition that began long before it", () => {
    const camp = event("DTSTART:20250601", "DTEND:20250801", "RRULE:FREQ=YEARLY");
    expect(starts(camp, at("2026-07-20T00:00", "2026-07-21T00:00"))).toEqual(["2026-05-31T22:00"]);
  });

  it("is sorted by the beginning, whole days first, then by title and end", () => {
    const lines = [
      ...event("DTSTART:20260105T000000", "SUMMARY:Timed"),
      ...event("DTSTART:20260105", "SUMMARY:b"),
      ...event("DTSTART:20260105", "SUMMARY:a", "DTEND:20260107"),
      ...event("DTSTART:20260105", "SUMMARY:a"),
      ...event("DTSTART:20260104", "SUMMARY:z"),
    ];
    expect(titles(lines)).toEqual(["z", "a", "a", "b", "Timed"]);
    const reversed = [
      ...event("DTSTART:20260105", "SUMMARY:a"),
      ...event("DTSTART:20260105", "SUMMARY:b"),
      ...event("DTSTART:20260105T000000", "SUMMARY:Timed"),
    ];
    expect(titles(reversed)).toEqual(["a", "b", "Timed"]);
    const [, first, second] = expand(lines);
    expect(Number(first?.end)).toBeLessThan(Number(second?.end));
  });

  it("gives the first events only, whatever the order of the file", () => {
    const daily = event("DTSTART:20200101T120000Z", "RRULE:FREQ=DAILY", "SUMMARY:daily");
    const early = event("DTSTART:20260101T110000Z", "SUMMARY:early");
    const lines = [...Array.from({ length: 20 }, () => daily).flat(), ...early];
    expect(titles(lines, { limit: 3 })).toEqual(["early", "daily", "daily"]);
    const atTheSameTime = event("DTSTART:20260101T120000Z", "SUMMARY:also");
    expect(titles([...lines, ...atTheSameTime], { limit: 3 })).toEqual(["early", "also", "daily"]);
    expect(expand(lines, { limit: 0 })).toEqual([]);
    expect(expand(lines, { limit: 1e6 })).toHaveLength(20 * 365 + 1);
  });
});

describe("a series", () => {
  it("keeps its time of day when the clocks change", () => {
    expect(starts(event(BERLIN, "RRULE:FREQ=DAILY;COUNT=4"))).toEqual([
      "2026-03-27T09:00",
      "2026-03-28T09:00",
      "2026-03-29T08:00",
      "2026-03-30T08:00",
    ]);
    expect(
      starts(event("DTSTART;TZID=America/New_York:20261031T090000", "RRULE:FREQ=DAILY;COUNT=2")),
    ).toEqual(["2026-10-31T13:00", "2026-11-01T14:00"]);
  });

  it("takes as long every time with DTEND and by the calendar with DURATION", () => {
    const night = "DTSTART;TZID=Europe/Berlin:20260327T220000";
    const rule = "RRULE:FREQ=DAILY;COUNT=2";
    expect(spans(event(night, "DTEND;TZID=Europe/Berlin:20260328T220000", rule))).toEqual([
      "2026-03-27T21:00/2026-03-28T21:00",
      "2026-03-28T21:00/2026-03-29T21:00",
    ]);
    expect(spans(event(night, "DURATION:P1D", rule))).toEqual([
      "2026-03-27T21:00/2026-03-28T21:00",
      "2026-03-28T21:00/2026-03-29T20:00",
    ]);
  });

  it("ends at an UNTIL in every form, the last date included", () => {
    expect(count("20260330T080000Z")).toBe(4);
    expect(count("20260330T075959Z")).toBe(3);
    expect(count("20260330T100000")).toBe(4);
    expect(count("20260330T095959")).toBe(3);
    expect(count("20260330")).toBe(4);
    expect(count("20260330", "DTSTART:20260327")).toBe(4);
    expect(count("20260330T220000Z", "DTSTART:20260327")).toBe(4);
    expect(count("20260330T080000Z", "DTSTART:20260327T100000")).toBe(4);
    expect(count("20200101")).toBe(1);
  });

  it("is only its first date when the rule cannot be read", () => {
    for (const rule of ["FREQ=HOURLY", "nonsense", "FREQ=DAILY;UNTIL=soon", "FREQ=DAILY;COUNT=0"]) {
      expect(starts(event(BERLIN, `RRULE:${rule}`, "RDATE;TZID=Europe/Berlin:20260401T100000"))).toEqual([
        "2026-03-27T09:00",
        "2026-04-01T08:00",
      ]);
    }
  });

  it("leaves out the dates of EXDATE in every form", () => {
    expect(left("EXDATE;TZID=Europe/Berlin:20260327T100000,20260329T100000")).toEqual(["28", "30"]);
    expect(left("EXDATE:20260328T090000Z", "EXDATE:20260329T100000")).toEqual(["27", "30"]);
    expect(left("EXDATE;VALUE=DATE:20260328,broken")).toEqual(["27", "29", "30"]);
    expect(left("EXDATE;TZID=America/New_York:20260330T040000")).toEqual(["27", "28", "29"]);
    expect(left("EXDATE:20260328T100000Z", "EXDATE:00010101", "EXDATE:99991231")).toHaveLength(4);
  });

  it("leaves out whole days, also when the exception has a time", () => {
    const lines = event("DTSTART:20260327", "RRULE:FREQ=DAILY;COUNT=3", "EXDATE:20260327,20260328T000000");
    expect(starts(lines)).toEqual(["2026-03-28T23:00"]);
  });

  it("gets the dates of RDATE, each once, a period with its own end", () => {
    const lines = event(
      "DTSTART;TZID=Europe/Berlin:20260105T100000",
      "DTEND;TZID=Europe/Berlin:20260105T110000",
      "RRULE:FREQ=DAILY;COUNT=2",
      "RDATE;TZID=Europe/Berlin:20260106T100000,20260110T120000,broken",
      "RDATE;VALUE=DATE:20260111",
      "RDATE:20260112T120000Z,20350101T000000Z",
      "RDATE;VALUE=PERIOD:20260113T120000Z/20260113T150000Z,20260114T120000Z/PT5M,20260115T120000Z/x",
      "EXDATE:20260112T120000Z",
    );
    expect(spans(lines)).toEqual([
      "2026-01-05T09:00/2026-01-05T10:00",
      "2026-01-06T09:00/2026-01-06T10:00",
      "2026-01-10T11:00/2026-01-10T12:00",
      "2026-01-11T09:00/2026-01-11T10:00",
      "2026-01-13T12:00/2026-01-13T15:00",
      "2026-01-14T12:00/2026-01-14T12:05",
      "2026-01-15T12:00/2026-01-15T13:00",
    ]);
  });

  it("gets added dates in its own terms: whole days, local time", () => {
    expect(starts(event("DTSTART:20260105", "RDATE:20260107,20260109T150000"))).toEqual([
      "2026-01-04T23:00",
      "2026-01-06T23:00",
      "2026-01-08T23:00",
    ]);
    expect(starts(event("DTSTART:20260105T100000", "RDATE:20260106T120000Z"))).toEqual([
      "2026-01-05T09:00",
      "2026-01-06T12:00",
    ]);
  });
});

// A change of one date of the series "s".
const changeOf = (id: string, title: string): string[] =>
  event("UID:s", `RECURRENCE-ID${id}`, "DTSTART:20260113T150000Z", `SUMMARY:${title}`);

describe("versions of an event", () => {
  const series = event(
    "UID:s",
    "DTSTART;TZID=Europe/Berlin:20260105T100000",
    "RRULE:FREQ=WEEKLY;COUNT=3",
    "SUMMARY:series",
  );
  const change = (date: string, ...lines: string[]): string[] =>
    event("UID:s", `RECURRENCE-ID;TZID=Europe/Berlin:${date}T100000`, ...lines);

  it("replaces a date that was moved and renamed, whichever comes first in the file", () => {
    const moved = change(
      "20260112",
      "DTSTART:20260113T150000Z",
      "SUMMARY:moved",
      "RRULE:FREQ=DAILY",
      "RDATE:20260301",
    );
    for (const lines of [
      [...series, ...moved],
      [...moved, ...series],
    ]) {
      expect(starts(lines)).toEqual(["2026-01-05T09:00", "2026-01-13T15:00", "2026-01-19T09:00"]);
      expect(titles(lines)).toEqual(["series", "moved", "series"]);
    }
  });

  it("knows a moved date by its instant, its local time or its day", () => {
    for (const id of [":20260112T090000Z", ":20260112T100000", ";VALUE=DATE:20260112"]) {
      const other = changeOf(id, "moved");
      expect(titles([...series, ...other])).toEqual(["series", "moved", "series"]);
    }
  });

  it("leaves out a date that was cancelled", () => {
    const cancelled = change("20260112", "DTSTART:20260112T090000Z", "STATUS:CANCELLED");
    expect(starts([...series, ...cancelled])).toEqual(["2026-01-05T09:00", "2026-01-19T09:00"]);
  });

  it("finds a date that was moved into the span and not one that was moved out of it", () => {
    const span = { from: Date.UTC(2026, 1, 1), to: Date.UTC(2026, 2, 1) };
    const into = change("20260112", "DTSTART:20260210T090000Z", "SUMMARY:moved");
    expect(titles([...series, ...into], span)).toEqual(["moved"]);
    const week = { from: Date.UTC(2026, 0, 11), to: Date.UTC(2026, 0, 14) };
    expect(titles([...series, ...into], week)).toEqual([]);
  });

  it("uses the highest SEQUENCE, of equal ones the last", () => {
    expect(titles([...version("2", "new"), ...version("1", "old"), ...version("x", "older")])).toEqual([
      "new",
    ]);
    expect(expand([...place("first"), ...place("second")]).map(({ location }) => location)).toEqual([
      "second",
    ]);
    const old = change("20260112", "SEQUENCE:3", "DTSTART:20260113T150000Z", "SUMMARY:newest");
    const older = change("20260112", "SEQUENCE:2", "DTSTART:20260114T150000Z", "SUMMARY:older");
    expect(titles([...series, ...old, ...older])).toEqual(["series", "newest", "series"]);
    expect(titles([...series, ...older, ...old])).toEqual(["series", "newest", "series"]);
    const again = change("20260112", "SEQUENCE:3", "DTSTART:20260113T150000Z", "SUMMARY:again");
    expect(titles([...series, ...old, ...again])).toEqual(["series", "again", "series"]);
  });

  it("knows two changes of the same date by its instant, and those of different dates apart", () => {
    const same = [
      ...changeOf(";TZID=Europe/Berlin:20260112T100000", "first"),
      ...changeOf(":20260112T090000Z", "second"),
    ];
    expect(titles([...series, ...same])).toEqual(["series", "second", "series"]);
    const others = [...changeOf(":20260112T100000", "a"), ...changeOf(":20260119T100000", "b")];
    expect(titles([...series, ...others])).toEqual(["series", "a", "b"]);
  });

  it("drops a cancelled series with its changed dates", () => {
    const cancelled = event("UID:s", "SEQUENCE:5", "DTSTART:20260105T090000Z", "STATUS:CANCELLED");
    expect(expand([...series, ...change("20260112", "DTSTART:20260113"), ...cancelled])).toEqual([]);
  });

  it("keeps different events that share an identity and events that have none", () => {
    const waste = (day: string, title = "paper"): string[] =>
      event("UID:same", `DTSTART:${day}`, `SUMMARY:${title}`);
    expect(expand([...waste("20260105"), ...waste("20260106"), ...waste("20260107T100000")])).toHaveLength(3);
    expect(titles([...waste("20260105"), ...waste("20260105", "plastic")])).toEqual(["paper", "plastic"]);
    const nameless = event("DTSTART:20260105", "SUMMARY:x");
    expect(expand([...nameless, ...nameless])).toHaveLength(2);
  });

  it("shows a changed date whose series is not in the file", () => {
    const moved = change("20260112", "DTSTART:20260113T150000Z");
    expect(expand(moved)).toHaveLength(1);
    expect(expand([...moved, ...change("20260119", "DTSTART:20260120")])).toHaveLength(2);
  });
});

describe("hostile files", () => {
  // Generous for a slow machine; the reader itself needs a fraction of it.
  const LIMIT_MS = 5000;

  it("stay fast with rules that never match or never end", () => {
    const rules = [
      "FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30",
      "FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30;COUNT=99999999",
      "FREQ=DAILY;COUNT=99999999999999999999",
      "FREQ=DAILY;INTERVAL=99999999999999999999",
      "FREQ=MONTHLY;BYDAY=5MO;BYSETPOS=300",
    ];
    const lines = Array.from({ length: 5000 }, (_, index) =>
      event(`UID:${index}`, "DTSTART:00010101", `RRULE:${rules[index % rules.length]}`),
    ).flat();
    expect(timed(() => expand(lines))).toBeLessThan(LIMIT_MS);
  });

  it("stop being expanded when the values of their rules cost too much", () => {
    // Every weekday with every ordinal; most of them do not exist in a month.
    const weekdays = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
    const ordinals = Array.from({ length: 48 }, (_, index) => index + 6);
    const days = weekdays
      .flatMap((day) => ordinals.flatMap((nth) => [`${nth}${day}`, `-${nth}${day}`]))
      .join();
    const rule = `RRULE:FREQ=YEARLY;BYMONTH=1,2,3,4,5,6,7,8,9,10,11,12;BYDAY=${days}`;
    const costly = Array.from({ length: 100 }, () =>
      event("DTSTART:00010101T000000", "DTEND:99990101T000000", rule),
    ).flat();
    const last = event("DTSTART:20260101", "RRULE:FREQ=DAILY", "SUMMARY:last");
    expect(lastDates([...costly, ...last])).toBe(1);
  });

  it("stop being expanded when they cost too much", () => {
    const rule = `RRULE:FREQ=DAILY;BYHOUR=${numbers(24)};BYMINUTE=${numbers(60)};BYSETPOS=1`;
    const costly = Array.from({ length: 12 }, () => event("DTSTART:20260101T000000", rule)).flat();
    const last = event("DTSTART:20260101", "RRULE:FREQ=DAILY", "SUMMARY:last");
    expect(lastDates(last)).toBe(365);
    expect(lastDates([...costly, ...last])).toBe(1);
  });

  it("stay fast with 100 000 exceptions and dates", () => {
    const dates = Array.from({ length: 100_000 }, (_, index) => `${dayText(index % 80_000)}T100000`).join();
    const lines = event(
      "DTSTART;TZID=Europe/Berlin:19700101T100000",
      "RRULE:FREQ=DAILY",
      `EXDATE;TZID=Europe/Berlin:${dates}`,
      `RDATE;TZID=America/New_York:${dates}`,
    );
    let found = 0;
    expect(timed(() => (found = expand(lines).length))).toBeLessThan(LIMIT_MS);
    expect(found).toBe(365);
  });

  it("stay fast with nesting, open components and endless lines", () => {
    const nested = Array.from({ length: 100_000 }, (_, index) => `BEGIN:X${index}`);
    const unbalanced = Array.from({ length: 100_000 }, (_, index) => (index % 2 === 0 ? "BEGIN:A" : "END:B"));
    const long = event(
      "DTSTART:20260105",
      `SUMMARY:${" \\n;".repeat(500_000)}`,
      `X;A="${";=".repeat(500_000)}`,
    );
    expect(
      timed(() => parseCalendar(["BEGIN:VCALENDAR", ...nested, ...unbalanced, ...long].join("\n"))),
    ).toBeLessThan(LIMIT_MS);
  });

  it("stay fast with components that open again and again below a deep nesting", () => {
    const lines = Array.from({ length: 200_000 }, (_, index) => `BEGIN:X${index % 50_000}`);
    const text = [...lines, ...lines.map((line) => line.replace("BEGIN", "END"))].join("\n");
    expect(timed(() => parseCalendar(`BEGIN:VCALENDAR\n${text}`))).toBeLessThan(LIMIT_MS);
  });

  it("give the years 1 and 9999 without an error", () => {
    const lines = [
      ...event("DTSTART:00010101T000000"),
      ...event("DTSTART:99991231T235959", "RRULE:FREQ=DAILY"),
    ];
    expect(expand(lines)).toEqual([]);
    expect(expand(lines, { from: -1e14, to: Date.UTC(10_000, 0, 5) }).length).toBeGreaterThan(0);
  });
});

describe("decodeCalendarBytes", () => {
  it("is offered beside the reader", () => {
    expect(parseCalendar(decodeCalendarBytes(new TextEncoder().encode(calendar()))).name).toBeNull();
  });
});

const atHour = (hour: string, title: string): string[] =>
  event(`DTSTART:20260105T${hour}0000Z`, `SUMMARY:${title}`);

describe("details of a series", () => {
  it("reads an added date without a zone on the clock of its series", () => {
    const lines = event("DTSTART;TZID=Europe/Berlin:20260105T100000", "RDATE:20260106T150000");
    expect(starts(lines)).toEqual(["2026-01-05T09:00", "2026-01-06T14:00"]);
  });

  it("finds a date between the kept ones after it has thrown later ones away", () => {
    const lines = [
      ...atHour("01", "a"),
      ...atHour("02", "b"),
      ...atHour("04", "d"),
      // Enough to make the expansion throw away what cannot be among the first.
      ...Array.from({ length: 1100 }, () => atHour("09", "later")).flat(),
      ...atHour("03", "c"),
    ];
    expect(titles(lines, { limit: 3 })).toEqual(["a", "b", "c"]);
  });

  it("walks an old series with an end from the span on, not from its beginning", () => {
    const never = event(
      "DTSTART:20200101T000000",
      "DTEND:20200101T010000",
      "RRULE:FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30",
    );
    const last = event("DTSTART:20260101", "RRULE:FREQ=DAILY", "SUMMARY:last");
    expect(lastDates([...Array.from({ length: 1000 }, () => never).flat(), ...last])).toBe(365);
  });

  it("changes a described zone at the time of day its description gives", () => {
    const zone = [
      "BEGIN:VTIMEZONE",
      "TZID:Own",
      "BEGIN:STANDARD",
      "DTSTART:19701025T030000",
      "TZOFFSETFROM:+0300",
      "TZOFFSETTO:+0200",
      "RRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=10",
      "END:STANDARD",
      "BEGIN:DAYLIGHT",
      "DTSTART:19700329T020000",
      "TZOFFSETFROM:+0200",
      "TZOFFSETTO:+0300",
      "RRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=3",
      "END:DAYLIGHT",
      "END:VTIMEZONE",
    ];
    expect(starts([...zone, ...event("DTSTART;TZID=Own:20260329T010000")])).toEqual(["2026-03-28T23:00"]);
  });

  it("passes over a part of a described zone without its new offset", () => {
    const zone = [
      "BEGIN:VTIMEZONE",
      "TZID:Own",
      "BEGIN:STANDARD",
      "DTSTART:19700101T000000",
      "TZOFFSETTO:+0200",
      "END:STANDARD",
      "BEGIN:DAYLIGHT",
      "DTSTART:20260101T000000",
      "END:DAYLIGHT",
      "END:VTIMEZONE",
    ];
    expect(starts([...zone, ...event("DTSTART;TZID=Own:20260601T120000")])).toEqual(["2026-06-01T10:00"]);
  });

  it("takes an identity of blanks for none and one with blanks around it for the same", () => {
    const blank = event("UID: ", "DTSTART:20260105", "SUMMARY:x");
    expect(expand([...blank, ...blank])).toHaveLength(2);
    const padded = [
      ...event("UID:p", "DTSTART:20260105", "SUMMARY:x"),
      ...event("UID: p ", "DTSTART:20260105", "SUMMARY:x"),
    ];
    expect(expand(padded)).toHaveLength(1);
  });

  it("tells a whole day from a time at midnight with the same identity and title", () => {
    const lines = [
      ...event("UID:d", "DTSTART:20260105", "SUMMARY:x"),
      ...event("UID:d", "DTSTART:20260105T000000", "SUMMARY:x"),
    ];
    expect(expand(lines)).toHaveLength(2);
  });
});
