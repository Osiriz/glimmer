import { describe, expect, it } from "vitest";
import { DAY_MS } from "./days";
import { bindRule, datesBetween, parseRule } from "./recurrence";
import type { Budget, Recurrence } from "./recurrence";

const wall = (text: string): number => Date.parse(`${text.length === 10 ? `${text}T09:00` : text}Z`);
const plenty = (): Budget => ({ left: 10_000_000 });

const countTo = (length: number): string => Array.from({ length }, (_, index) => index).join(",");
function bind(rule: string, start: string, allDay = false): Recurrence {
  const parsed = parseRule(rule);
  const recurrence = parsed && bindRule(parsed, wall(start), allDay, plenty());
  if (recurrence === null) throw new Error("Expected a readable rule.");
  return recurrence;
}

// The first dates of a rule: the day, with the time only where a rule changes it.
function dates(rule: string, start: string, count = 1000, until = "2100-01-01"): string[] {
  const found = datesBetween(bind(rule, start), wall(start), wall(until), plenty()).slice(0, count);
  return found.map((date) => new Date(date).toISOString().slice(0, 16).replace("T09:00", ""));
}

// Dates written short: "1997-09: 2 9 16" are three days of one month.
function days(...months: string[]): string[] {
  return months.flatMap((month) => {
    const [name = "", list = ""] = month.split(": ");
    return list.split(" ").map((day) => `${name}-${day.padStart(2, "0")}`);
  });
}

// RFC 5545, section 3.8.5.3, in the order of the standard (without the rules below a day). An endless rule is
// compared with the dates the standard prints before its dots.
const EXAMPLES: [string, string, string[]][] = [
  ["FREQ=DAILY;COUNT=10", "1997-09-02", days("1997-09: 2 3 4 5 6 7 8 9 10 11")],
  [
    "FREQ=DAILY;INTERVAL=2",
    "1997-09-02",
    days("1997-09: 2 4 6 8 10 12 14 16 18 20 22 24 26 28 30", "1997-10: 2 4"),
  ],
  ["FREQ=DAILY;INTERVAL=10;COUNT=5", "1997-09-02", days("1997-09: 2 12 22", "1997-10: 2 12")],
  ["FREQ=WEEKLY;COUNT=10", "1997-09-02", days("1997-09: 2 9 16 23 30", "1997-10: 7 14 21 28", "1997-11: 4")],
  [
    "FREQ=WEEKLY;INTERVAL=2;WKST=SU",
    "1997-09-02",
    days(
      "1997-09: 2 16 30",
      "1997-10: 14 28",
      "1997-11: 11 25",
      "1997-12: 9 23",
      "1998-01: 6 20",
      "1998-02: 3 17",
    ),
  ],
  [
    "FREQ=WEEKLY;COUNT=10;WKST=SU;BYDAY=TU,TH",
    "1997-09-02",
    days("1997-09: 2 4 9 11 16 18 23 25 30", "1997-10: 2"),
  ],
  [
    "FREQ=WEEKLY;INTERVAL=2;COUNT=8;WKST=SU;BYDAY=TU,TH",
    "1997-09-02",
    days("1997-09: 2 4 16 18 30", "1997-10: 2 14 16"),
  ],
  [
    "FREQ=MONTHLY;COUNT=10;BYDAY=1FR",
    "1997-09-05",
    days(
      "1997-09: 5",
      "1997-10: 3",
      "1997-11: 7",
      "1997-12: 5",
      "1998-01: 2",
      "1998-02: 6",
      "1998-03: 6",
      "1998-04: 3",
      "1998-05: 1",
      "1998-06: 5",
    ),
  ],
  [
    "FREQ=MONTHLY;INTERVAL=2;COUNT=10;BYDAY=1SU,-1SU",
    "1997-09-07",
    days("1997-09: 7 28", "1997-11: 2 30", "1998-01: 4 25", "1998-03: 1 29", "1998-05: 3 31"),
  ],
  [
    "FREQ=MONTHLY;COUNT=6;BYDAY=-2MO",
    "1997-09-22",
    days("1997-09: 22", "1997-10: 20", "1997-11: 17", "1997-12: 22", "1998-01: 19", "1998-02: 16"),
  ],
  [
    "FREQ=MONTHLY;BYMONTHDAY=-3",
    "1997-09-28",
    days("1997-09: 28", "1997-10: 29", "1997-11: 28", "1997-12: 29", "1998-01: 29", "1998-02: 26"),
  ],
  [
    "FREQ=MONTHLY;COUNT=10;BYMONTHDAY=2,15",
    "1997-09-02",
    days("1997-09: 2 15", "1997-10: 2 15", "1997-11: 2 15", "1997-12: 2 15", "1998-01: 2 15"),
  ],
  [
    "FREQ=MONTHLY;COUNT=10;BYMONTHDAY=1,-1",
    "1997-09-30",
    days("1997-09: 30", "1997-10: 1 31", "1997-11: 1 30", "1997-12: 1 31", "1998-01: 1 31", "1998-02: 1"),
  ],
  [
    "FREQ=MONTHLY;INTERVAL=18;COUNT=10;BYMONTHDAY=10,11,12,13,14,15",
    "1997-09-10",
    days("1997-09: 10 11 12 13 14 15", "1999-03: 10 11 12 13"),
  ],
  [
    "FREQ=MONTHLY;INTERVAL=2;BYDAY=TU",
    "1997-09-02",
    days("1997-09: 2 9 16 23 30", "1997-11: 4 11 18 25", "1998-01: 6 13 20 27", "1998-03: 3 10 17 24 31"),
  ],
  [
    "FREQ=YEARLY;COUNT=10;BYMONTH=6,7",
    "1997-06-10",
    [1997, 1998, 1999, 2000, 2001].flatMap((year) => [`${year}-06-10`, `${year}-07-10`]),
  ],
  [
    "FREQ=YEARLY;INTERVAL=2;COUNT=10;BYMONTH=1,2,3",
    "1997-03-10",
    [
      "1997-03-10",
      ...[1999, 2001, 2003].flatMap((year) => [`${year}-01-10`, `${year}-02-10`, `${year}-03-10`]),
    ],
  ],
  [
    "FREQ=YEARLY;INTERVAL=3;COUNT=10;BYYEARDAY=1,100,200",
    "1997-01-01",
    [
      ...days("1997-01: 1", "1997-04: 10", "1997-07: 19", "2000-01: 1", "2000-04: 9", "2000-07: 18"),
      ...days("2003-01: 1", "2003-04: 10", "2003-07: 19", "2006-01: 1"),
    ],
  ],
  ["FREQ=YEARLY;BYDAY=20MO", "1997-05-19", ["1997-05-19", "1998-05-18", "1999-05-17"]],
  ["FREQ=YEARLY;BYWEEKNO=20;BYDAY=MO", "1997-05-12", ["1997-05-12", "1998-05-11", "1999-05-17"]],
  [
    "FREQ=YEARLY;BYMONTH=3;BYDAY=TH",
    "1997-03-13",
    days("1997-03: 13 20 27", "1998-03: 5 12 19 26", "1999-03: 4 11 18 25"),
  ],
  [
    "FREQ=YEARLY;BYDAY=TH;BYMONTH=6,7,8",
    "1997-06-05",
    days("1997-06: 5 12 19 26", "1997-07: 3 10 17 24 31", "1997-08: 7 14 21 28", "1998-06: 4 11 18 25"),
  ],
  [
    "FREQ=MONTHLY;BYDAY=FR;BYMONTHDAY=13",
    "1998-02-13",
    ["1998-02-13", "1998-03-13", "1998-11-13", "1999-08-13", "2000-10-13"],
  ],
  [
    "FREQ=MONTHLY;BYDAY=SA;BYMONTHDAY=7,8,9,10,11,12,13",
    "1997-09-13",
    days(
      "1997-09: 13",
      "1997-10: 11",
      "1997-11: 8",
      "1997-12: 13",
      "1998-01: 10",
      "1998-02: 7",
      "1998-03: 7",
      "1998-04: 11",
      "1998-05: 9",
      "1998-06: 13",
    ),
  ],
  [
    "FREQ=YEARLY;INTERVAL=4;BYMONTH=11;BYDAY=TU;BYMONTHDAY=2,3,4,5,6,7,8",
    "1996-11-05",
    ["1996-11-05", "2000-11-07", "2004-11-02"],
  ],
  [
    "FREQ=MONTHLY;COUNT=3;BYDAY=TU,WE,TH;BYSETPOS=3",
    "1997-09-04",
    ["1997-09-04", "1997-10-07", "1997-11-06"],
  ],
  [
    "FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-2",
    "1997-09-29",
    days(
      "1997-09: 29",
      "1997-10: 30",
      "1997-11: 27",
      "1997-12: 30",
      "1998-01: 29",
      "1998-02: 26",
      "1998-03: 30",
    ),
  ],
  [
    "FREQ=DAILY;BYHOUR=9,10;BYMINUTE=0,20,40",
    "1997-09-02",
    [
      "1997-09-02",
      ...["09:20", "09:40", "10:00", "10:20", "10:40"].map((time) => `1997-09-02T${time}`),
      "1997-09-03",
    ],
  ],
  ["FREQ=WEEKLY;INTERVAL=2;COUNT=4;BYDAY=TU,SU;WKST=MO", "1997-08-05", days("1997-08: 5 10 19 24")],
  ["FREQ=WEEKLY;INTERVAL=2;COUNT=4;BYDAY=TU,SU;WKST=SU", "1997-08-05", days("1997-08: 5 17 19 31")],
  [
    "FREQ=MONTHLY;BYMONTHDAY=15,30;COUNT=5",
    "2007-01-15",
    days("2007-01: 15 30", "2007-02: 15", "2007-03: 15 30"),
  ],
];

describe("the examples of RFC 5545", () => {
  it.each(EXAMPLES)("%s", (rule, start, expected) => {
    const isEndless = !rule.includes("COUNT");
    expect(dates(rule, start, isEndless ? expected.length : 1000)).toEqual(expected);
  });

  it("gives every day in January for three years, written in two ways", () => {
    const daily = dates("FREQ=DAILY;BYMONTH=1", "1998-01-01", 93);
    expect(daily).toHaveLength(93);
    expect(daily.at(-1)).toBe("2000-01-31");
    expect(dates("FREQ=YEARLY;BYMONTH=1;BYDAY=SU,MO,TU,WE,TH,FR,SA", "1998-01-01", 93)).toEqual(daily);
  });
});

describe("dates a calendar does not have", () => {
  it("skips the 31st and the 30th in short months", () => {
    expect(dates("FREQ=MONTHLY;COUNT=4", "2026-01-31")).toEqual([
      "2026-01-31",
      "2026-03-31",
      "2026-05-31",
      "2026-07-31",
    ]);
    expect(dates("FREQ=MONTHLY;BYMONTHDAY=30;COUNT=3", "2026-01-30")).toEqual([
      "2026-01-30",
      "2026-03-30",
      "2026-04-30",
    ]);
  });

  it("gives 29 February in leap years only", () => {
    expect(dates("FREQ=YEARLY", "2092-02-29", 3, "2110-01-01")).toEqual([
      "2092-02-29",
      "2096-02-29",
      "2104-02-29",
    ]);
  });

  it("passes over an ordinal that is too large and an impossible date", () => {
    expect(dates("FREQ=MONTHLY;BYDAY=5SU,-5MO;COUNT=4", "2026-01-01")).toEqual(
      days("2026-01: 1", "2026-03: 2 29", "2026-05: 31"),
    );
    expect(dates("FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30", "2026-01-01")).toEqual(["2026-01-01"]);
  });
});

describe("the parts of a rule", () => {
  it("counts the first date although the rule does not match it", () => {
    expect(dates("FREQ=WEEKLY;BYDAY=MO;COUNT=3", "2026-12-25")).toEqual([
      "2026-12-25",
      "2026-12-28",
      "2027-01-04",
    ]);
    expect(dates("FREQ=DAILY;COUNT=1", "2026-12-25")).toEqual(["2026-12-25"]);
  });

  it("counts weeks and days of the year from the end", () => {
    expect(dates("FREQ=YEARLY;BYWEEKNO=-1", "2026-12-31", 3)).toEqual([
      "2026-12-31",
      "2027-12-30",
      "2028-12-28",
    ]);
    expect(dates("FREQ=YEARLY;BYYEARDAY=-1,366", "2027-12-31", 3)).toEqual([
      "2027-12-31",
      "2028-12-31",
      "2029-12-31",
    ]);
  });

  it("finds the week that begins in the year before and the one that ends in the year after", () => {
    expect(dates("FREQ=YEARLY;BYWEEKNO=1;BYDAY=MO", "2025-12-29", 3)).toEqual([
      "2025-12-29",
      "2027-01-04",
      "2028-01-03",
    ]);
    const lastWeek = bind("FREQ=YEARLY;BYWEEKNO=53;BYDAY=SU", "2016-01-03");
    expect(datesBetween(lastWeek, wall("2027-01-01"), wall("2027-02-01"), plenty())).toEqual([
      wall("2027-01-03"),
    ]);
  });

  it("combines weeks with other parts, whose ordinals then mean nothing", () => {
    expect(dates("FREQ=YEARLY;BYWEEKNO=20;BYMONTHDAY=12", "1997-05-12", 2)).toEqual([
      "1997-05-12",
      "1998-05-12",
    ]);
    expect(dates("FREQ=YEARLY;BYWEEKNO=20,30;BYMONTH=5;BYDAY=3MO", "1997-05-12", 2)).toEqual([
      "1997-05-12",
      "1998-05-11",
    ]);
    expect(dates("FREQ=YEARLY;BYYEARDAY=1,132;BYWEEKNO=20", "1997-05-12", 2)).toEqual([
      "1997-05-12",
      "1998-05-12",
    ]);
  });

  it("takes an ordinal beside a day of the month as a further condition, in a month and in a year", () => {
    expect(dates("FREQ=MONTHLY;BYMONTHDAY=8,9,30;BYDAY=2MO,-1FR", "2026-02-09", 4)).toEqual([
      "2026-02-09",
      "2026-03-09",
      "2026-06-08",
      "2026-10-30",
    ]);
    expect(dates("FREQ=YEARLY;BYMONTHDAY=19;BYDAY=20MO", "1997-05-19", 2)).toEqual([
      "1997-05-19",
      "2003-05-19",
    ]);
  });

  it("limits a daily rule by weekday, ordinals left aside, and by day of the month", () => {
    expect(dates("FREQ=DAILY;BYDAY=1MO,TU", "2026-12-21", 4)).toEqual(days("2026-12: 21 22 28 29"));
    expect(dates("FREQ=DAILY;BYMONTHDAY=-1", "2026-01-31", 2)).toEqual(["2026-01-31", "2026-02-28"]);
  });

  it("leaves an ordinal aside in a week", () => {
    expect(dates("FREQ=WEEKLY;BYDAY=2TU", "2026-12-22", 3)).toEqual([
      "2026-12-22",
      "2026-12-29",
      "2027-01-05",
    ]);
  });

  it("picks positions out of the whole period, also before the first date", () => {
    expect(dates("FREQ=WEEKLY;BYDAY=MO,WE,FR;BYSETPOS=2,-1", "2026-12-23", 4)).toEqual([
      ...days("2026-12: 23 25 30"),
      "2027-01-01",
    ]);
  });

  it("gives every date once, in order, however the rule lists them", () => {
    expect(dates("FREQ=MONTHLY;BYMONTHDAY=31,-1,1,2,1", "2026-01-01", 5)).toEqual(
      days("2026-01: 1 2 31", "2026-02: 1 2"),
    );
  });

  it("takes the times a rule leaves open from the first date", () => {
    expect(dates("FREQ=DAILY;BYHOUR=20,8", "2026-01-01T08:15", 3)).toEqual([
      "2026-01-01T08:15",
      "2026-01-01T20:15",
      "2026-01-02T08:15",
    ]);
    const seconds = bind("FREQ=DAILY;BYSECOND=60,5", "2026-01-01T08:15:05");
    expect(datesBetween(seconds, seconds.first, seconds.first + 1000 * 60, plenty())).toEqual([
      wall("2026-01-01T08:15:05"),
      wall("2026-01-01T08:15:59"),
    ]);
  });

  it("has no times for whole days", () => {
    const recurrence = bind("FREQ=DAILY;BYHOUR=9,10", "2026-01-01T00:00", true);
    expect(recurrence.times).toEqual([0]);
  });
});

describe("the end of a COUNT", () => {
  // The same rule once counted by the reader and once cut off here.
  it.each([
    ["FREQ=DAILY;INTERVAL=3", "2026-01-01", 500],
    ["FREQ=DAILY;BYHOUR=8,9,20", "2026-01-01", 500],
    ["FREQ=DAILY;BYDAY=MO,TU", "2026-01-01", 100],
    ["FREQ=WEEKLY;BYDAY=MO,WE,SU;INTERVAL=2", "2026-01-01", 200],
    ["FREQ=WEEKLY;BYDAY=MO,WE,SU", "2026-01-04", 7],
    ["FREQ=WEEKLY;BYDAY=MO,WE,SU", "2026-01-04", 2],
    ["FREQ=WEEKLY;BYMONTH=2,3", "2026-01-01", 40],
    // Parts that leave days out: the periods do not all have the same number of dates.
    ["FREQ=DAILY;BYMONTHDAY=1,15", "2026-01-01", 40],
    ["FREQ=DAILY;BYYEARDAY=1,-1", "2026-01-01", 40],
    ["FREQ=DAILY;BYWEEKNO=2,30", "2026-01-05", 40],
    ["FREQ=WEEKLY;BYDAY=MO,WE,SU;BYSETPOS=1", "2026-01-05", 40],
    ["FREQ=WEEKLY;BYDAY=MO,WE;BYHOUR=8,9", "2026-01-05", 41],
    ["FREQ=DAILY;BYHOUR=8,9", "2026-01-01", 3],
    ["FREQ=MONTHLY;BYDAY=-1FR", "2026-01-01", 300],
    ["FREQ=YEARLY", "2026-01-01", 50],
  ])("%s from %s, %i dates", (rule, start, count) => {
    const all = dates(rule, start, count);
    expect(all).toHaveLength(count);
    expect(dates(`${rule};COUNT=${count}`, start)).toEqual(all);
  });

  it("takes only what it needed from the budget", () => {
    const parsed = parseRule("FREQ=MONTHLY;COUNT=10");
    const budget = { left: 1000 };
    if (parsed) bindRule(parsed, wall("2026-01-01"), false, budget);
    expect(budget.left).toBeLessThan(1000);
    expect(budget.left).toBeGreaterThan(900);
  });

  it("does not matter when it is centuries away", () => {
    expect(bind("FREQ=DAILY;COUNT=99999999999999999999", "2026-01-01").last).toBe(Infinity);
    expect(bind("FREQ=YEARLY;COUNT=5000", "2026-01-01").last).toBe(Infinity);
    expect(bind("FREQ=DAILY;COUNT=5", "9999-01-01").last).toBe(Infinity);
  });

  it("leaves the first date alone when it cannot be found with the budget", () => {
    const impossible = bind("FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30;COUNT=5", "0001-01-01");
    expect(impossible.last).toBe(impossible.first);
    const parsed = parseRule("FREQ=MONTHLY;COUNT=100");
    const budget = { left: 20 };
    expect(parsed && bindRule(parsed, 0, false, budget)?.last).toBe(0);
    expect(budget.left).toBeLessThanOrEqual(0);
  });
});

describe("datesBetween", () => {
  it("jumps to the span instead of walking there", () => {
    for (const rule of [
      "FREQ=DAILY",
      "FREQ=WEEKLY",
      "FREQ=MONTHLY",
      "FREQ=YEARLY",
      "FREQ=DAILY;INTERVAL=7",
    ]) {
      const budget = plenty();
      const before = budget.left;
      const found = datesBetween(bind(rule, "0001-01-01"), wall("2026-01-01"), wall("2026-12-31"), budget);
      expect(found.length).toBeGreaterThan(0);
      expect(before - budget.left).toBeLessThan(1200);
    }
  });

  it("keeps the rhythm of an interval", () => {
    const recurrence = bind("FREQ=DAILY;INTERVAL=3", "2010-01-01");
    const [first] = datesBetween(recurrence, wall("2026-01-01"), wall("2026-01-10"), plenty());
    expect((Number(first) - recurrence.first) % (3 * DAY_MS)).toBe(0);
    expect(dates("FREQ=MONTHLY;INTERVAL=5", "2026-02-10", 4)).toEqual([
      "2026-02-10",
      "2026-07-10",
      "2026-12-10",
      "2027-05-10",
    ]);
  });

  it("takes the first and the last moment of the span", () => {
    const recurrence = bind("FREQ=DAILY", "2026-01-01");
    const { first } = recurrence;
    expect(datesBetween(recurrence, first, first, plenty())).toEqual([first]);
    expect(datesBetween(recurrence, first + DAY_MS, first + 2 * DAY_MS, plenty())).toEqual([
      first + DAY_MS,
      first + 2 * DAY_MS,
    ]);
  });

  it("finds nothing after a huge interval or outside the span", () => {
    const recurrence = bind("FREQ=YEARLY;INTERVAL=99999999999999999999999", "2026-01-01");
    expect(datesBetween(recurrence, wall("2027-01-01"), wall("9999-01-01"), plenty())).toEqual([]);
    expect(datesBetween(bind("FREQ=DAILY", "2026-01-01"), 0, wall("2025-01-01"), plenty())).toEqual([]);
  });

  it("stops when the budget is used up", () => {
    const budget = { left: 20 };
    const found = datesBetween(bind("FREQ=DAILY", "2026-01-01"), 0, wall("2100-01-01"), budget);
    expect(found.length).toBeLessThan(20);
    expect(found[0]).toBe(wall("2026-01-01"));
  });
});

describe("parseRule", () => {
  it("ignores case, blanks, unknown parts and the Gregorian calendar by name", () => {
    const rule = parseRule("freq=monthly; byday=2tu;X-OTHER=1;RSCALE=gregorian;SKIP=OMIT;;UNTIL=20270101");
    expect(rule?.frequency).toBe("MONTHLY");
    expect(rule?.weekdays.size).toBe(1);
    expect(rule?.until).toBe("20270101");
    // A part without a value is none, whatever it looks like.
    expect(parseRule("FREQ=DAILY;COUNTX")?.count).toBeNull();
  });

  it("reads a rule as long as one may be, and no longer one", () => {
    const longest = "FREQ=DAILY;X-OTHER=".padEnd(10_000, "1");
    expect(parseRule(longest)?.frequency).toBe("DAILY");
    expect(parseRule(`${longest}1`)).toBeNull();
  });

  it.each([
    "",
    "INTERVAL=2",
    "FREQ=HOURLY",
    "FREQ=SECONDLY;INTERVAL=10",
    "FREQ=DAILY;INTERVAL=0",
    "FREQ=DAILY;INTERVAL=x",
    "FREQ=DAILY;COUNT=0",
    "FREQ=DAILY;COUNT=-1",
    "FREQ=DAILY;COUNT=12x",
    "FREQ=MONTHLY;BYMONTHDAY=1.5",
    "FREQ=MONTHLY;BYMONTHDAY=x1",
    "FREQ=MONTHLY;BYMONTHDAY=1x",
    "FREQ=DAILY;BYHOUR=-1",
    "FREQ=DAILY;BYMINUTE=-1",
    "FREQ=DAILY;BYSECOND=-1",
    "FREQ=WEEKLY;BYDAY=XMO",
    "FREQ=WEEKLY;WKST=XX",
    "FREQ=YEARLY;BYMONTH=13",
    "FREQ=YEARLY;BYMONTH=-1",
    "FREQ=MONTHLY;BYMONTHDAY=0",
    "FREQ=MONTHLY;BYMONTHDAY=1,,2",
    "FREQ=YEARLY;BYYEARDAY=367",
    "FREQ=YEARLY;BYWEEKNO=54",
    "FREQ=MONTHLY;BYSETPOS=0",
    "FREQ=DAILY;BYHOUR=24",
    "FREQ=DAILY;BYMINUTE=60",
    "FREQ=DAILY;BYSECOND=61",
    "FREQ=WEEKLY;BYDAY=MONDAY",
    "FREQ=WEEKLY;BYDAY=XX",
    "FREQ=YEARLY;BYDAY=54MO",
    "FREQ=YEARLY;RSCALE=CHINESE",
    "FREQ=MONTHLY;RSCALE=GREGORIAN;SKIP=FORWARD",
    `FREQ=DAILY;BYMONTH=${"1,".repeat(6000)}1`,
  ])("refuses %.50s", (text) => {
    expect(parseRule(text)).toBeNull();
  });

  it("refuses more times a day than every minute", () => {
    const rule = parseRule(
      `FREQ=DAILY;BYHOUR=${countTo(24)};BYMINUTE=${countTo(60)};BYSECOND=${countTo(60)}`,
    );
    expect(rule && bindRule(rule, 0, false, plenty())).toBeNull();
    const minutes = parseRule(`FREQ=DAILY;BYHOUR=${countTo(24)};BYMINUTE=${countTo(60)}`);
    expect(minutes && bindRule(minutes, 0, false, plenty())?.times).toHaveLength(1440);
  });
});

describe("the days a period does not have", () => {
  it.each([
    // No 31 February: it must not turn up as 3 March in the period of February.
    ["FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=3,31", "2026-02-03", ["2026-02-03", "2026-04-03", "2026-06-03"]],
    // June and July have four Sundays: the fifth from the end is none.
    [
      "FREQ=MONTHLY;INTERVAL=2;BYDAY=-5SU,-1SU",
      "2026-01-25",
      ["2026-01-25", "2026-03-01", "2026-03-29", "2026-05-03", "2026-05-31", "2026-07-26"],
    ],
    // January has four Sundays: the fifth one is not the first one of February.
    ["FREQ=MONTHLY;INTERVAL=2;BYDAY=1SU,5SU", "2026-01-04", ["2026-01-04", "2026-03-01", "2026-03-29"]],
    // The first week of 2031 begins in 2030.
    ["FREQ=YEARLY;INTERVAL=2;BYWEEKNO=1;BYDAY=MO", "2027-01-04", ["2027-01-04", "2029-01-01", "2030-12-30"]],
  ])("%s", (rule, start, expected) => {
    expect(dates(rule, start, expected.length)).toEqual(expected);
  });

  it("finds a day of the month in every month of a year", () => {
    const found = dates("FREQ=YEARLY;BYMONTHDAY=15", "2026-01-15", 13);
    expect(found.slice(0, 3)).toEqual(["2026-01-15", "2026-02-15", "2026-03-15"]);
    expect(found.slice(11)).toEqual(["2026-12-15", "2027-01-15"]);
  });
});

// What the dates of a rule cost in the first days after its beginning.
const spent = (rule: string, start: string, to: string): number => {
  const budget = plenty();
  const before = budget.left;
  datesBetween(bind(rule, start), wall(start), wall(to), budget);
  return before - budget.left;
};
const upTo = (length: number): string => Array.from({ length }, (_, index) => index + 1).join(",");

describe("the budget", () => {
  it("is charged for every value of every part of a rule", () => {
    let rule = "FREQ=DAILY;BYMONTH=1";
    let cost = spent(rule, "2026-01-05", "2026-01-20");
    for (const part of [`BYMONTHDAY=${upTo(31)}`, `BYYEARDAY=${upTo(31)}`, `BYWEEKNO=${upTo(53)}`]) {
      rule = `${rule};${part}`;
      const more = spent(rule, "2026-01-05", "2026-01-20");
      expect(more, part).toBeGreaterThan(cost);
      cost = more;
    }
  });

  it("is charged twelve times for the values of a yearly rule", () => {
    expect(spent("FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30", "2026-01-01", "2026-03-01")).toBeGreaterThan(24);
  });

  it("is not spent on months after the asked span", () => {
    // January to March at four units each.
    expect(spent("FREQ=MONTHLY", "2026-01-10", "2026-03-10")).toBe(12);
  });

  it("gives no further date once it is used up", () => {
    const recurrence = bind("FREQ=DAILY", "2026-01-01");
    // Two days at three units each.
    const found = datesBetween(recurrence, recurrence.first, wall("2100-01-01"), { left: 6 });
    expect(found).toEqual([recurrence.first, recurrence.first + DAY_MS]);
  });

  it("finds the end of a COUNT with its last unit", () => {
    const parsed = parseRule("FREQ=MONTHLY;COUNT=3");
    const last = parsed && bindRule(parsed, wall("2026-01-01"), false, { left: 12 })?.last;
    expect(last).toBe(wall("2026-03-01"));
  });

  it("is not needed for an endless rule or a COUNT of one", () => {
    const endless = parseRule("FREQ=MONTHLY");
    expect(endless && bindRule(endless, 0, false, { left: 0 })?.last).toBe(Infinity);
    const single = parseRule("FREQ=MONTHLY;COUNT=1");
    const budget = { left: 1000 };
    expect(single && bindRule(single, 0, false, budget)?.last).toBe(0);
    expect(budget.left).toBe(1000);
  });

  it("is enough for a long weekly COUNT, whose weeks are skipped", () => {
    const recurrence = bind("FREQ=WEEKLY;BYDAY=SU,MO,TU,WE,TH,FR,SA;COUNT=40000", "2026-01-01");
    expect(recurrence.last).toBe(recurrence.first + 39_999 * DAY_MS);
  });
});
