import { describe, expect, it } from "vitest";
import { civilDay, DAY_MS, dayNumber, daysInMonth, daysInYear, weekdayOf, weekStartOf } from "./days";

describe("day numbers", () => {
  it("agree with Date over 800 years, in both directions", () => {
    for (let number = dayNumber(1600, 1, 1); number < dayNumber(2400, 1, 1); number += 1) {
      const date = new Date(number * DAY_MS);
      const expected = { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
      const civil = civilDay(number);
      if (
        civil.year !== expected.year ||
        civil.month !== expected.month ||
        civil.day !== expected.day ||
        dayNumber(civil.year, civil.month, civil.day) !== number ||
        weekdayOf(number) !== date.getUTCDay()
      ) {
        expect({ number, ...civil }).toEqual({ number, ...expected });
      }
    }
    expect(dayNumber(1970, 1, 1)).toBe(0);
  });

  it("know the first and the last years a file can name", () => {
    expect(civilDay(dayNumber(1, 1, 1))).toEqual({ year: 1, month: 1, day: 1 });
    expect(dayNumber(1, 1, 1) * DAY_MS).toBe(Date.parse("0001-01-01T00:00:00Z"));
    expect(dayNumber(9999, 12, 31) * DAY_MS).toBe(Date.parse("9999-12-31T00:00:00Z"));
    expect(weekdayOf(dayNumber(1, 1, 1))).toBe(1);
  });
});

describe("lengths and weeks", () => {
  it("know the leap years", () => {
    expect([1900, 2000, 2024, 2026].map(daysInYear)).toEqual([365, 366, 366, 365]);
    expect([1900, 2000, 2024, 2026].map((year) => daysInMonth(year, 2))).toEqual([28, 29, 29, 28]);
  });

  it("know the months", () => {
    const months = Array.from({ length: 12 }, (_, index) => daysInMonth(2026, index + 1));
    expect(months).toEqual([31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
  });

  it("find the beginning of a week for every weekday it can begin with", () => {
    const friday = dayNumber(2026, 12, 25);
    const starts = Array.from({ length: 7 }, (_, weekStart) => civilDay(weekStartOf(friday, weekStart)).day);
    expect(starts).toEqual([20, 21, 22, 23, 24, 25, 19]);
  });
});
