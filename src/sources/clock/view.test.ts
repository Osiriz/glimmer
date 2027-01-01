import { describe, expect, it } from "vitest";
import { ROUND_TRACK, tickPath } from "../../sourcekit/roundShapes";
import { CLOCK_DEFAULT_STYLE } from "./model";
import { buildClockView, buildRoundClock, isoWeek } from "./view";
import type { RoundClock } from "./view";

const card = { style: CLOCK_DEFAULT_STYLE, minimal: false };

/**
 * A moment in this PC's time zone, so the expectations hold wherever the tests run.
 * @param year the year
 * @param month the month, 1 to 12
 * @param day the day of the month
 * @param hours the hour, 0 to 23
 * @param minutes the minute
 * @param seconds the second
 * @returns the epoch time in ms
 */
function local(year: number, month: number, day: number, hours = 0, minutes = 0, seconds = 0): number {
  return new Date(year, month - 1, day, hours, minutes, seconds).getTime();
}

describe("buildClockView", () => {
  it("reproduces the example of the design (Thursday 10 December 2026, 10:13:37)", () => {
    const view = buildClockView(card, local(2026, 12, 10, 10, 13, 37));
    expect(view.dateText).toBe("Thu · 10 Dec 2026");
    expect(view.weekText).toBe("CW 50");
    expect(view.hoursMinutes).toBe("10:13");
    expect(view.seconds).toBe("37");
    expect(view.secondsPercent).toBe("61.7%");
    expect(view.dayPercent).toBe("42.6%");
    expect(view.yearDayText).toBe("Day 344");
    // 343.43 of 365 days (the mock-up of the design shows a fixed 94.2 %).
    expect(view.yearPercent).toBe("94.1%");
    expect(view.style).toBe(card.style);
    expect(view.minimal).toBe(false);
  });

  it("passes the minimal switch on to the page", () => {
    expect(buildClockView({ ...card, minimal: true }, local(2026, 12, 10, 10, 13, 37)).minimal).toBe(true);
  });

  it("pads hours, minutes and seconds to two digits", () => {
    const view = buildClockView(card, local(2026, 1, 2, 3, 4, 5));
    expect(view.hoursMinutes).toBe("03:04");
    expect(view.seconds).toBe("05");
    expect(view.dateText).toBe("Fri · 2 Jan 2026");
  });

  it("starts the bars empty at midnight and on 1 January", () => {
    const view = buildClockView(card, local(2026, 1, 1));
    expect(view.secondsPercent).toBe("0.0%");
    expect(view.dayPercent).toBe("0.0%");
    expect(view.yearPercent).toBe("0.0%");
    expect(view.yearDayText).toBe("Day 1");
  });

  it("keeps the bars below full on the last second of the day and the year", () => {
    const view = buildClockView(card, local(2026, 12, 31, 23, 59, 59));
    expect(view.secondsPercent).toBe("98.3%");
    expect(view.dayPercent).toBe("100.0%");
    expect(view.yearPercent).toBe("100.0%");
    expect(view.yearDayText).toBe("Day 365");
  });

  it("counts 29 February in a leap year", () => {
    expect(buildClockView(card, local(2028, 3, 1)).yearDayText).toBe("Day 61");
    expect(buildClockView(card, local(2027, 3, 1)).yearDayText).toBe("Day 60");
    expect(buildClockView(card, local(2028, 12, 31)).yearDayText).toBe("Day 366");
  });

  it("shows the time in UTC and the Unix time of the same moment", () => {
    const at = Date.UTC(2026, 11, 10, 18, 13, 37);
    const view = buildClockView(card, at);
    expect(view.utcText).toBe("18:13");
    expect(view.unixText).toBe(String(at / 1000));
    expect(view.unixText).toMatch(/^\d{10}$/);
  });

  it("does not change from one second to the next except in the second, the seconds bar and the Unix time", () => {
    const first = buildClockView(card, local(2026, 6, 15, 12, 0, 10));
    const second = buildClockView(card, local(2026, 6, 15, 12, 0, 11));
    expect(second.seconds).not.toBe(first.seconds);
    expect(second.secondsPercent).not.toBe(first.secondsPercent);
    expect(second.unixText).not.toBe(first.unixText);
    expect(second.dateText).toBe(first.dateText);
    expect(second.hoursMinutes).toBe(first.hoursMinutes);
    expect(second.yearDayText).toBe(first.yearDayText);
  });

  it("names every weekday and month", () => {
    const weekdays = new Set<string>();
    const months = new Set<string>();
    for (let day = 0; day < 366; day += 1) {
      const [weekday, rest] = buildClockView(card, local(2026, 1, 1 + day, 12)).dateText.split(" · ");
      weekdays.add(weekday ?? "");
      months.add(rest?.split(" ")[1] ?? "");
    }
    expect(weekdays.size).toBe(7);
    expect(months.size).toBe(12);
    expect([...weekdays, ...months]).not.toContain("");
  });
});

describe("isoWeek", () => {
  it.each([
    [2026, 1, 1, 1],
    [2026, 12, 10, 50],
    [2026, 12, 31, 53],
    [2027, 1, 1, 53],
    [2027, 1, 3, 53],
    [2027, 1, 4, 1],
    [2024, 12, 30, 1],
    [2021, 1, 3, 53],
    [2020, 12, 31, 53],
    [2026, 3, 29, 13],
    [2026, 3, 30, 14],
  ])("%i-%i-%i is week %i", (year, month, day, week) => {
    expect(isoWeek(new Date(year, month - 1, day, 12))).toBe(week);
  });
});

/**
 * The round view on Wednesday, 17 June 2026, 14:34.
 * @param seconds the second
 * @param minimal the minimal setting
 * @returns the round view
 */
function roundAt(seconds: number, minimal = false): RoundClock {
  return buildRoundClock(buildClockView({ ...card, minimal }, local(2026, 6, 17, 14, 34, seconds)));
}

describe("buildRoundClock", () => {
  it("names the date without the year", () => {
    expect(roundAt(50).dateText).toBe("Wed · 17 Jun");
  });

  it("lights one of its 60 ticks for every second that has passed, every fifth one longer", () => {
    const { ticks } = roundAt(50);
    expect(ticks).toHaveLength(60);
    expect(ticks.filter((tick) => tick.color !== ROUND_TRACK)).toHaveLength(50);
    expect(ticks.filter((tick) => tick.width === 6)).toHaveLength(12);
    expect(roundAt(0).ticks.every((tick) => tick.color === ROUND_TRACK)).toBe(true);
  });

  it("is the same with the minimal setting", () => {
    expect(roundAt(50, true)).toEqual(roundAt(50));
  });
});

describe("the ticks of the round clock", () => {
  it("places one tick every six degrees", () => {
    expect(roundAt(50).ticks[15]?.d).toBe(tickPath(90, 206, 230));
    expect(roundAt(50).ticks[16]?.d).toBe(tickPath(96, 214, 230));
  });

  it("runs the lit ticks from the primary accent to the second one", () => {
    const { ticks } = roundAt(59);
    expect(ticks[0]?.color).toBe("color-mix(in srgb, var(--primary-2) 0%, var(--primary))");
    expect(ticks[30]?.color).toBe("color-mix(in srgb, var(--primary-2) 51%, var(--primary))");
  });
});
