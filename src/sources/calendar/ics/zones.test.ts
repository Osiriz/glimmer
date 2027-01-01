import { afterEach, describe, expect, it, vi } from "vitest";
import { DAY_MS } from "./days";
import { bindRule, parseRule } from "./recurrence";
import { definedZone, ianaZone, MAX_ZONES, toEpoch, toWall, UTC, ZoneBook } from "./zones";
import type { Observance, Zone } from "./zones";

const HOUR = 3_600_000;
const wall = (text: string): number => Date.parse(`${text}Z`);
const plenty = () => ({ left: 1_000_000 });

function zone(name: string): Zone {
  const found = ianaZone(name);
  if (found === null) throw new Error("Expected a zone of the runtime.");
  return found;
}

function observance(start: string, rule: string | null, offsetFrom: number, offsetTo: number): Observance {
  const parsed = rule === null ? null : parseRule(rule);
  return {
    start: wall(start),
    dates: [],
    recurrence: parsed && bindRule(parsed, wall(start), false, plenty()),
    until: Infinity,
    offsetFrom,
    offsetTo,
  };
}

// The description Outlook writes for Germany.
const GERMANY = [
  observance("1601-01-01T03:00:00", "FREQ=YEARLY;BYDAY=-1SU;BYMONTH=10", 2 * HOUR, HOUR),
  observance("1601-01-01T02:00:00", "FREQ=YEARLY;BYDAY=-1SU;BYMONTH=3", HOUR, 2 * HOUR),
];

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ianaZone", () => {
  it("knows the offsets around the changes of Berlin and New York to the second", () => {
    const berlin = zone("Europe/Berlin");
    const spring = Date.UTC(2026, 2, 29, 1);
    expect([berlin.offsetAt(spring - 1), berlin.offsetAt(spring)]).toEqual([HOUR, 2 * HOUR]);
    const newYork = zone("America/New_York");
    const autumn = Date.UTC(2026, 10, 1, 6);
    expect([newYork.offsetAt(autumn - 1), newYork.offsetAt(autumn)]).toEqual([-4 * HOUR, -5 * HOUR]);
  });

  it("knows offsets of zero, of half an hour and with seconds", () => {
    expect(Object.is(zone("UTC").offsetAt(0), 0)).toBe(true);
    expect(zone("Asia/Kolkata").offsetAt(0)).toBe(5.5 * HOUR);
    expect(zone("Europe/Berlin").offsetAt(Date.UTC(1850, 0, 1))).toBe((53 * 60 + 28) * 1000);
  });

  it("ignores case, knows a zone once and refuses an unknown one", () => {
    expect(ianaZone("europe/BERLIN")).toBe(zone("Europe/Berlin"));
    expect(ianaZone("Mars/Olympus")).toBeNull();
  });

  it("remembers offsets, but not without end", () => {
    const asked = vi.fn();
    const { DateTimeFormat } = Intl;
    vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function (...options) {
      const real = new DateTimeFormat(...options);
      const format = (date?: Date | number): string => {
        asked();
        return real.format(date);
      };
      return { format } as Intl.DateTimeFormat;
    });
    const tokyo = zone("Asia/Tokyo");
    tokyo.offsetAt(0);
    const once = asked.mock.calls.length;
    tokyo.offsetAt(1000);
    expect(asked).toHaveBeenCalledTimes(once);
    // A block without a change needs its two ends only, and stays known beside the next one.
    expect(once).toBe(2);
    tokyo.offsetAt(6 * DAY_MS);
    const both = asked.mock.calls.length;
    tokyo.offsetAt(0);
    expect(asked).toHaveBeenCalledTimes(both);
    for (let block = 1; block <= 16_384; block += 1) tokyo.offsetAt(block * 6 * DAY_MS);
    const full = asked.mock.calls.length;
    tokyo.offsetAt(0);
    expect(asked.mock.calls.length).toBeGreaterThan(full);
  });
});

describe("toEpoch and toWall", () => {
  it("are the inverse of each other away from a change", () => {
    const berlin = zone("Europe/Berlin");
    const epoch = toEpoch(berlin, wall("2026-07-01T12:00:00"));
    expect(epoch).toBe(Date.UTC(2026, 6, 1, 10));
    expect(toWall(berlin, epoch)).toBe(wall("2026-07-01T12:00:00"));
    expect(toEpoch(UTC, 5)).toBe(5);
  });

  it("read a skipped time with the offset before the change", () => {
    expect(toEpoch(zone("Europe/Berlin"), wall("2026-03-29T02:30:00"))).toBe(Date.UTC(2026, 2, 29, 1, 30));
    // The example of RFC 5545, section 3.3.5.
    expect(toEpoch(zone("America/New_York"), wall("2007-03-11T02:30:00"))).toBe(Date.UTC(2007, 2, 11, 7, 30));
  });

  it("read a time that occurs twice as the first one", () => {
    expect(toEpoch(zone("Europe/Berlin"), wall("2026-10-25T02:30:00"))).toBe(Date.UTC(2026, 9, 25, 0, 30));
    expect(toEpoch(zone("America/New_York"), wall("2007-11-04T01:30:00"))).toBe(Date.UTC(2007, 10, 4, 5, 30));
  });

  it("read the hours just before and after a change", () => {
    const berlin = zone("Europe/Berlin");
    expect(toEpoch(berlin, wall("2026-03-29T01:59:00"))).toBe(Date.UTC(2026, 2, 29, 0, 59));
    expect(toEpoch(berlin, wall("2026-03-29T03:00:00"))).toBe(Date.UTC(2026, 2, 29, 1));
    expect(toEpoch(berlin, wall("2026-10-25T01:59:00"))).toBe(Date.UTC(2026, 9, 24, 23, 59));
    expect(toEpoch(berlin, wall("2026-10-25T03:00:00"))).toBe(Date.UTC(2026, 9, 25, 2));
  });
});

describe("definedZone", () => {
  it("agrees with the runtime on the rules of today", () => {
    const defined = definedZone({ id: "x", observances: GERMANY }, plenty());
    const berlin = zone("Europe/Berlin");
    for (let epoch = Date.UTC(1997, 0, 1); epoch < Date.UTC(2037, 0, 1); epoch += 5 * HOUR) {
      if (defined?.offsetAt(epoch) !== berlin.offsetAt(epoch)) expect(epoch).toBeNull();
    }
    expect(defined?.offsetAt(Date.UTC(2026, 6, 1))).toBe(2 * HOUR);
  });

  it("uses the offset before the first change for everything earlier", () => {
    const defined = definedZone(
      { id: "x", observances: [observance("2000-01-01T00:00:00", null, HOUR, 3 * HOUR)] },
      plenty(),
    );
    expect(defined?.offsetAt(0)).toBe(HOUR);
    expect(defined?.offsetAt(Date.UTC(2026, 0, 1))).toBe(3 * HOUR);
  });

  it("ends a rule at its UNTIL and reads single dates", () => {
    const summer = {
      ...observance("2000-04-01T00:00:00", "FREQ=YEARLY", 0, HOUR),
      until: Date.UTC(2002, 0, 1),
    };
    const winter = {
      ...observance("2000-10-01T00:00:00", null, HOUR, 0),
      dates: [wall("2001-10-01T00:00:00")],
    };
    const defined = definedZone({ id: "x", observances: [summer, winter] }, plenty());
    const july = [2000, 2001, 2002].map((year) => defined?.offsetAt(Date.UTC(year, 6, 1)));
    expect(july).toEqual([HOUR, HOUR, 0]);
  });

  it("takes a change exactly at the UNTIL, which is in UTC", () => {
    const summer = observance("2000-04-01T00:00:00", "FREQ=YEARLY", 0, HOUR);
    const lastChange = Date.UTC(2002, 9, 1) - HOUR;
    const december = [lastChange, lastChange - 1].map((until) => {
      const winter = { ...observance("2000-10-01T00:00:00", "FREQ=YEARLY", HOUR, 0), until };
      return definedZone({ id: "x", observances: [summer, winter] }, plenty())?.offsetAt(
        Date.UTC(2002, 11, 1),
      );
    });
    expect(december).toEqual([0, HOUR]);
  });

  it("is nothing without observances", () => {
    expect(definedZone({ id: "x", observances: [] }, plenty())).toBeNull();
  });
});

describe("ZoneBook", () => {
  const outlook = { id: "W. Europe Standard Time", observances: GERMANY };

  it("finds IANA names, also behind the prefix of a program", () => {
    const book = new ZoneBook([], plenty());
    expect(book.zoneOf("Europe/Berlin")).toBe(zone("Europe/Berlin"));
    expect(book.zoneOf("/mozilla.org/20050126_1/Europe/Berlin")).toBe(zone("Europe/Berlin"));
    expect(book.zoneOf("/mozilla.org/20050126_1/America/Argentina/Buenos_Aires")).toBe(
      zone("America/Argentina/Buenos_Aires"),
    );
    expect(book.zoneOf("program/America/Argentina/Buenos_Aires")).toBe(
      zone("America/Argentina/Buenos_Aires"),
    );
    expect(book.zoneOf("UTC")).toBe(zone("UTC"));
  });

  it("uses the description of the file for other names, in any case", () => {
    const book = new ZoneBook([outlook], plenty());
    const found = book.zoneOf("w. europe standard time");
    expect(found?.offsetAt(Date.UTC(2026, 6, 1))).toBe(2 * HOUR);
    expect(book.zoneOf("W. Europe Standard Time")).toBe(found);
  });

  it("prefers the description for a short name and the runtime for a region", () => {
    const strange = [observance("1990-01-01T00:00:00", null, 7 * HOUR, 7 * HOUR)];
    const book = new ZoneBook(
      [
        { id: "EST", observances: strange },
        { id: "Europe/Berlin", observances: strange },
        { id: "Custom/Place", observances: strange },
      ],
      plenty(),
    );
    expect(book.zoneOf("EST")?.offsetAt(0)).toBe(7 * HOUR);
    expect(book.zoneOf("Europe/Berlin")?.offsetAt(0)).toBe(HOUR);
    expect(book.zoneOf("Custom/Place")?.offsetAt(0)).toBe(7 * HOUR);
  });

  it("does not know a name nobody describes, an empty description or an endless name", () => {
    const book = new ZoneBook([{ id: "Empty", observances: [] }], plenty());
    expect(book.zoneOf("Customized Time Zone")).toBeNull();
    expect(book.zoneOf("Empty")).toBeNull();
    expect(book.zoneOf("x/".repeat(100_000))).toBeNull();
  });

  it("takes a name of up to 128 characters", () => {
    const ids = ["x".repeat(128), "x".repeat(129)];
    const book = new ZoneBook(
      ids.map((id) => ({ id, observances: GERMANY })),
      plenty(),
    );
    expect(ids.map((id) => book.zoneOf(id) !== null)).toEqual([true, false]);
  });

  it("looks up a limited number of names", () => {
    const book = new ZoneBook([], plenty());
    for (let index = 0; index < MAX_ZONES; index += 1) book.zoneOf(`Nowhere ${index}`);
    expect(book.zoneOf("Europe/Berlin")).toBeNull();
  });
});
