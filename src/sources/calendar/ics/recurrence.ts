/**
 * Recurrence rules (RFC 5545, section 3.3.10) on wall time, for the frequencies from daily to yearly.
 *
 * A rule is worked off period by period (a day, a week, a month, a year). The periods are counted from the first date,
 * so the search jumps to the first one that matters instead of walking there. A rule with COUNT has to be walked once,
 * when it is read: that turns the count into a last date. The work is counted against a budget, because a file can hold
 * any number of rules that never match.
 */

import { civilDay, DAY_MS, dayNumber, daysInMonth, daysInYear, weekdayOf, weekStartOf } from "./days";
import type { CivilDay } from "./days";

type Frequency = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";

/** A set of numbers of a BY part; empty when the rule does not have it. */
type Part = ReadonlySet<number>;

/** A rule as written. */
export interface RecurrenceRule {
  readonly frequency: Frequency;
  readonly interval: number;
  readonly count: number | null;
  /** The value of UNTIL, null without one. */
  readonly until: string | null;
  /** The weekday a week begins with, 0 (Sunday) to 6. */
  readonly weekStart: number;
  readonly months: Part;
  readonly monthDays: Part;
  readonly yearDays: Part;
  readonly weeks: Part;
  /** Weekdays with their ordinal, see `weekdayCode`. */
  readonly weekdays: Part;
  readonly positions: Part;
  readonly hours: Part;
  readonly minutes: Part;
  readonly seconds: Part;
}

/** A rule together with its first date: what the rule leaves open is filled in from it. */
export interface Recurrence {
  readonly frequency: Frequency;
  readonly interval: number;
  readonly weekStart: number;
  readonly months: Part;
  readonly monthDays: Part;
  readonly yearDays: Part;
  readonly weeks: Part;
  readonly weekdays: Part;
  readonly positions: Part;
  /** The times of day in milliseconds, ascending. */
  readonly times: readonly number[];
  /** The first date (wall time). It counts even when the rule does not match it. */
  readonly first: number;
  /** The last date a COUNT leaves, Infinity without one. */
  readonly last: number;
}

/** How much may still be computed; shared by everything that is read or expanded together. */
export interface Budget {
  left: number;
}

const NONE: Part = new Set();
const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
/** Longest rule that is read; one with every value of every part would be shorter. */
const MAX_RULE_LENGTH = 10_000;
/** An interval of this many days is longer than the calendar of iCalendar, which ends with the year 9999. */
const MAX_INTERVAL = 10_000_000;
/** The most times of one day (every minute). */
const MAX_TIMES = 1440;
/** Work one COUNT may cost, and the date after which its end does not matter any more. */
const COUNT_BUDGET = 100_000;
const COUNT_HORIZON = dayNumber(2200, 1, 1) * DAY_MS;

/**
 * A weekday with its ordinal as one number, so that a set can hold it.
 * @param ordinal 2 for the second, -1 for the last, 0 for every one
 * @param weekday 0 (Sunday) to 6
 * @returns the code: the ordinal is `code >> 3`, the weekday `code & 7`
 */
function weekdayCode(ordinal: number, weekday: number): number {
  return ordinal * 8 + weekday;
}

/**
 * Read a list of whole numbers.
 * @param text the values, separated by commas
 * @param min the smallest magnitude
 * @param max the largest magnitude
 * @param signed whether a value may count from the end
 * @returns the values, or null when one is out of range or no number
 */
function parseNumbers(text: string, min: number, max: number, signed: boolean): Part | null {
  const values = new Set<number>();
  for (const item of text.split(",")) {
    if (!/^[+-]?\d{1,3}$/.test(item)) return null;
    const value = Number(item);
    if ((value < 0 && !signed) || Math.abs(value) < min || Math.abs(value) > max) return null;
    values.add(value);
  }
  return values;
}

/**
 * Read a BYDAY list.
 * @param text the values, `MO,-1FR`
 * @returns the codes, or null when a value is no weekday
 */
function parseWeekdays(text: string): Part | null {
  const values = new Set<number>();
  for (const item of text.split(",")) {
    const match = /^([+-]?\d{1,2})?([A-Z]{2})$/.exec(item);
    const weekday = WEEKDAYS.indexOf(String(match?.[2]));
    const ordinal = Number(match?.[1] ?? 0);
    if (weekday === -1 || Math.abs(ordinal) > 53) return null;
    values.add(weekdayCode(ordinal, weekday));
  }
  return values;
}

/**
 * Read a positive whole number.
 * @param text the value
 * @returns the number, or null when it is none; a huge one is cut to what is still exact
 */
function parsePositive(text: string): number | null {
  if (!/^\d+$/.test(text)) return null;
  const value = Math.min(Number(text), Number.MAX_SAFE_INTEGER);
  return value === 0 ? null : value;
}

/**
 * Read an RRULE.
 * @param text the value of the property
 * @returns the rule, or null when it is unreadable or repeats more often than daily
 */
export function parseRule(text: string): RecurrenceRule | null {
  if (text.length > MAX_RULE_LENGTH) return null;
  const parts = new Map<string, string>();
  for (const part of text.replace(/\s/g, "").toUpperCase().split(";")) {
    const equals = part.indexOf("=");
    if (equals !== -1) parts.set(part.slice(0, equals), part.slice(equals + 1));
  }
  const frequency = parts.get("FREQ");
  if (frequency !== "DAILY" && frequency !== "WEEKLY" && frequency !== "MONTHLY" && frequency !== "YEARLY") {
    return null;
  }
  // Another calendar system or another way to treat missing days (RFC 7529) would give wrong dates here.
  if ((parts.get("RSCALE") ?? "GREGORIAN") !== "GREGORIAN" || (parts.get("SKIP") ?? "OMIT") !== "OMIT") {
    return null;
  }
  const numbers = (name: string, min: number, max: number, signed: boolean): Part | null => {
    const value = parts.get(name);
    return value === undefined ? NONE : parseNumbers(value, min, max, signed);
  };
  const interval = parsePositive(parts.get("INTERVAL") ?? "1");
  const countText = parts.get("COUNT");
  const count = countText === undefined ? null : parsePositive(countText);
  const weekStart = WEEKDAYS.indexOf(parts.get("WKST") ?? "MO");
  const months = numbers("BYMONTH", 1, 12, false);
  const monthDays = numbers("BYMONTHDAY", 1, 31, true);
  const yearDays = numbers("BYYEARDAY", 1, 366, true);
  const weeks = numbers("BYWEEKNO", 1, 53, true);
  const positions = numbers("BYSETPOS", 1, 366, true);
  const hours = numbers("BYHOUR", 0, 23, false);
  const minutes = numbers("BYMINUTE", 0, 59, false);
  const seconds = numbers("BYSECOND", 0, 60, false);
  const dayText = parts.get("BYDAY");
  const weekdays = dayText === undefined ? NONE : parseWeekdays(dayText);
  if (
    interval === null ||
    (countText !== undefined && count === null) ||
    weekStart === -1 ||
    months === null ||
    monthDays === null ||
    yearDays === null ||
    weeks === null ||
    positions === null ||
    hours === null ||
    minutes === null ||
    seconds === null ||
    weekdays === null
  ) {
    return null;
  }
  return {
    frequency,
    interval: Math.min(interval, MAX_INTERVAL),
    count,
    until: parts.get("UNTIL") ?? null,
    weekStart,
    months,
    monthDays,
    yearDays,
    weeks,
    weekdays,
    positions,
    hours,
    minutes,
    seconds,
  };
}

/**
 * Bind a rule to its first date.
 * @param rule the rule
 * @param first the first date (wall time)
 * @param allDay whether it is a date without a time (then the rule has no times either)
 * @param budget what finding the end of a COUNT may cost
 * @returns the recurrence, or null when it has more times in a day than can be handled
 */
export function bindRule(
  rule: RecurrenceRule,
  first: number,
  allDay: boolean,
  budget: Budget,
): Recurrence | null {
  const day = Math.floor(first / DAY_MS);
  const times = allDay ? [0] : timesOfDay(rule, first - day * DAY_MS);
  if (times.length > MAX_TIMES) return null;
  const { frequency, interval, weekStart, weeks, yearDays, positions } = rule;
  const recurrence: Recurrence = {
    ...impliedDays(rule, civilDay(day), weekdayOf(day)),
    frequency,
    interval,
    weekStart,
    weeks,
    yearDays,
    positions,
    times,
    first,
    last: Infinity,
  };
  return rule.count === null
    ? recurrence
    : { ...recurrence, last: lastOfCount(recurrence, rule.count, budget) };
}

/**
 * A part of a rule, or the value of the first date when the rule does not have it.
 * @param part the part
 * @param value the value of the first date
 * @returns a part that is not empty
 */
function orElse(part: Part, value: number): Part {
  return part.size === 0 ? new Set([value]) : part;
}

/**
 * The times of day a rule gives.
 * @param rule the rule
 * @param time the time of the first date, which fills in the parts the rule does not have
 * @returns the times in milliseconds, ascending; the list is cut soon after MAX_TIMES
 */
function timesOfDay(rule: RecurrenceRule, time: number): number[] {
  const seconds = Math.floor(time / 1000);
  const times = new Set<number>();
  for (const hour of orElse(rule.hours, Math.floor(seconds / 3600))) {
    for (const minute of orElse(rule.minutes, Math.floor(seconds / 60) % 60)) {
      if (times.size > MAX_TIMES) break;
      for (const second of orElse(rule.seconds, seconds % 60)) {
        times.add(((hour * 60 + minute) * 60 + Math.min(second, 59)) * 1000);
      }
    }
  }
  return [...times].toSorted((a, b) => a - b);
}

/**
 * The parts of a rule that name days, completed from the first date.
 * @param rule the rule
 * @param date the first date
 * @param weekday its weekday
 * @returns the parts; at least one of them is not empty unless the rule is daily
 */
function impliedDays(
  rule: RecurrenceRule,
  date: CivilDay,
  weekday: number,
): Pick<Recurrence, "months" | "monthDays" | "weekdays"> {
  const { frequency, months, monthDays } = rule;
  // An ordinal ("the second Tuesday") has a meaning in a month or a year only.
  const plain = frequency === "DAILY" || frequency === "WEEKLY" || rule.weeks.size > 0;
  const weekdays = plain ? new Set([...rule.weekdays].map((code) => code & 7)) : rule.weekdays;
  const given = { months, monthDays, weekdays };
  if (frequency === "DAILY" || weekdays.size > 0) return given;
  if (frequency === "WEEKLY") return { ...given, weekdays: new Set([weekday]) };
  if (monthDays.size > 0) return given;
  if (frequency === "MONTHLY") return { ...given, monthDays: new Set([date.day]) };
  if (rule.yearDays.size > 0) return given;
  if (rule.weeks.size > 0) return { ...given, weekdays: new Set([weekday]) };
  return {
    weekdays,
    monthDays: new Set([date.day]),
    months: months.size > 0 ? months : new Set([date.month]),
  };
}

/**
 * The period a day belongs to: the day itself, the first day of the week, the number of the month or the year.
 * @param recurrence the recurrence
 * @param day a day number
 * @returns the number of the period
 */
function periodOf(recurrence: Recurrence, day: number): number {
  const { frequency, weekStart } = recurrence;
  if (frequency === "DAILY") return day;
  if (frequency === "WEEKLY") return weekStartOf(day, weekStart);
  const { year, month } = civilDay(day);
  return frequency === "MONTHLY" ? year * 12 + month - 1 : year;
}

/**
 * The first day of a period.
 * @param frequency the frequency
 * @param period the number of the period
 * @returns its day number
 */
function periodStart(frequency: Frequency, period: number): number {
  if (frequency === "YEARLY") return dayNumber(period, 1, 1);
  if (frequency === "MONTHLY") return dayNumber(Math.floor(period / 12), (period % 12) + 1, 1);
  return period;
}

/**
 * How far apart the periods of a recurrence are.
 * @param recurrence the recurrence
 * @returns the distance in the unit of `periodOf`
 */
function periodStep(recurrence: Recurrence): number {
  const { frequency, interval } = recurrence;
  return frequency === "WEEKLY" ? interval * 7 : interval;
}

/**
 * Days counted from the beginning or the end of a month or year.
 * @param start the first day of the span
 * @param length its days
 * @param ordinals 1 for the first day, -1 for the last
 * @returns the days that exist in it
 */
function countedDays(start: number, length: number, ordinals: Part): number[] {
  const days: number[] = [];
  for (const ordinal of ordinals) {
    if (Math.abs(ordinal) <= length) days.push(ordinal > 0 ? start + ordinal - 1 : start + length + ordinal);
  }
  return days;
}

/**
 * The weekdays of a month or year.
 * @param start the first day of the span
 * @param length its days
 * @param weekdays the weekday codes
 * @returns the days that exist in it
 */
function weekdaysIn(start: number, length: number, weekdays: Part): number[] {
  const days: number[] = [];
  const end = start + length;
  for (const code of weekdays) {
    const ordinal = code >> 3;
    const weekday = code & 7;
    if (ordinal < 0) {
      const day = weekStartOf(end - 1, weekday) + (ordinal + 1) * 7;
      if (day >= start) days.push(day);
    } else {
      const first = weekStartOf(start + 6, weekday);
      const from = first + Math.max(ordinal - 1, 0) * 7;
      const to = ordinal === 0 ? end : Math.min(end, from + 1);
      for (let day = from; day < to; day += 7) days.push(day);
    }
  }
  return days;
}

/**
 * The days a recurrence may take place on in a month.
 * @param recurrence the recurrence
 * @param year the year
 * @param month 1 to 12
 * @returns the days, not yet checked against the other parts of the rule
 */
function daysOfMonth(recurrence: Recurrence, year: number, month: number): number[] {
  const { monthDays, weekdays } = recurrence;
  const start = dayNumber(year, month, 1);
  const length = daysInMonth(year, month);
  return monthDays.size > 0 ? countedDays(start, length, monthDays) : weekdaysIn(start, length, weekdays);
}

/**
 * The days a recurrence may take place on in a year.
 * @param recurrence the recurrence
 * @param year the year
 * @returns the days, not yet checked against the other parts of the rule
 */
function daysOfYear(recurrence: Recurrence, year: number): number[] {
  const { months, monthDays, yearDays, weeks, weekdays, weekStart } = recurrence;
  const start = dayNumber(year, 1, 1);
  if (yearDays.size > 0) return countedDays(start, daysInYear(year), yearDays);
  if (weeks.size > 0) {
    // The first week is the one with at least four days in the year; it can begin in the year before.
    const firstWeek = weekStartOf(start + 3, weekStart);
    const count = (weekStartOf(dayNumber(year + 1, 1, 4), weekStart) - firstWeek) / 7;
    return countedDays(0, count, weeks).flatMap((week) =>
      Array.from({ length: 7 }, (_, index) => firstWeek + week * 7 + index),
    );
  }
  if (monthDays.size === 0 && months.size === 0) return weekdaysIn(start, daysInYear(year), weekdays);
  const days: number[] = [];
  for (let month = 1; month <= 12; month += 1) {
    if (months.size === 0 || months.has(month)) days.push(...daysOfMonth(recurrence, year, month));
  }
  return days;
}

/**
 * The days a recurrence may take place on in one period.
 * @param recurrence the recurrence
 * @param period the number of the period
 * @returns the days, not yet checked against the other parts of the rule
 */
function daysOfPeriod(recurrence: Recurrence, period: number): number[] {
  switch (recurrence.frequency) {
    case "DAILY":
      return [period];
    case "WEEKLY":
      return [...recurrence.weekdays].map((weekday) => weekStartOf(period + 6, weekday));
    case "MONTHLY":
      return daysOfMonth(recurrence, Math.floor(period / 12), (period % 12) + 1);
    case "YEARLY":
      return daysOfYear(recurrence, period);
  }
}

/**
 * Whether a set names a position, counted from the beginning or from the end.
 * @param part the set; an empty one names all
 * @param index the position, from 1
 * @param length how many positions there are
 * @returns true when it does
 */
function names(part: Part, index: number, length: number): boolean {
  return part.size === 0 || part.has(index) || part.has(index - length - 1);
}

/**
 * Whether the weekday part of a rule names a day.
 * @param recurrence the recurrence
 * @param day the day number
 * @param date its date
 * @returns true when it does or there is no such part
 */
function namesWeekday(recurrence: Recurrence, day: number, date: CivilDay): boolean {
  const { frequency, months, weekdays } = recurrence;
  const weekday = weekdayOf(day);
  if (weekdays.size === 0 || weekdays.has(weekday)) return true;
  const inYear = frequency === "YEARLY" && months.size === 0;
  const index = inYear ? day - dayNumber(date.year, 1, 1) : date.day - 1;
  const length = inYear ? daysInYear(date.year) : daysInMonth(date.year, date.month);
  return (
    weekdays.has(weekdayCode(Math.floor(index / 7) + 1, weekday)) ||
    weekdays.has(weekdayCode(-Math.floor((length - 1 - index) / 7) - 1, weekday))
  );
}

/**
 * Whether the week part of a rule names a day.
 * @param recurrence the recurrence
 * @param day the day number
 * @returns true when it does or there is no such part
 */
function namesWeek(recurrence: Recurrence, day: number): boolean {
  const { weeks, weekStart } = recurrence;
  if (weeks.size === 0) return true;
  // The fourth day of a week lies in the year the week belongs to.
  const middle = weekStartOf(day, weekStart) + 3;
  const { year } = civilDay(middle);
  const start = dayNumber(year, 1, 1);
  const last = weekStartOf(dayNumber(year, 12, 28), weekStart) + 3;
  return names(weeks, Math.floor((middle - start) / 7) + 1, Math.floor((last - start) / 7) + 1);
}

/**
 * Whether a day fulfils every part of a rule.
 * @param recurrence the recurrence
 * @param day the day number
 * @returns true when it does
 */
function matches(recurrence: Recurrence, day: number): boolean {
  const { months, monthDays, yearDays } = recurrence;
  const date = civilDay(day);
  return (
    (months.size === 0 || months.has(date.month)) &&
    names(monthDays, date.day, daysInMonth(date.year, date.month)) &&
    names(yearDays, day - dayNumber(date.year, 1, 1) + 1, daysInYear(date.year)) &&
    namesWeek(recurrence, day) &&
    namesWeekday(recurrence, day, date)
  );
}

/**
 * The dates of one period.
 * @param recurrence the recurrence
 * @param period the number of the period
 * @param budget what may be computed
 * @returns the dates (wall time), ascending
 */
function datesOfPeriod(recurrence: Recurrence, period: number, budget: Budget): number[] {
  const { frequency, months, monthDays, yearDays, weeks, weekdays, times, positions } = recurrence;
  const candidates = daysOfPeriod(recurrence, period);
  const days = [...new Set(candidates)].filter((day) => matches(recurrence, day)).toSorted((a, b) => a - b);
  // The values of the rule count as well: a long list of days that do not exist costs time and gives nothing.
  const values = months.size + monthDays.size + yearDays.size + weeks.size + weekdays.size;
  budget.left -=
    1 + (frequency === "YEARLY" ? 12 : 1) * values + candidates.length + days.length * times.length;
  const dates: number[] = [];
  for (const day of days) {
    for (const time of times) dates.push(day * DAY_MS + time);
  }
  return dates.filter((_, index) => names(positions, index + 1, dates.length));
}

/**
 * Go through the dates of a recurrence, beginning near `from`, however long ago the first date is.
 * @param recurrence the recurrence
 * @param from the earliest date (wall time)
 * @param to the latest date
 * @param budget what may be computed
 * @param visit called with each date after the first one, ascending; returns false to stop
 */
function walk(
  recurrence: Recurrence,
  from: number,
  to: number,
  budget: Budget,
  visit: (wall: number) => boolean,
): void {
  const { frequency, first } = recurrence;
  const anchor = periodOf(recurrence, Math.floor(first / DAY_MS));
  const step = periodStep(recurrence);
  const wanted = periodOf(recurrence, Math.floor(from / DAY_MS));
  // The weeks of a year reach a few days into the years beside it: one period earlier, one week later.
  let index = Math.max(0, Math.floor((wanted - anchor) / step) - 1);
  while (budget.left > 0) {
    const period = anchor + index * step;
    if ((periodStart(frequency, period) - 7) * DAY_MS > to) return;
    for (const wall of datesOfPeriod(recurrence, period, budget)) {
      if (wall > first && wall >= from && wall <= to && !visit(wall)) return;
    }
    index += 1;
  }
}

/**
 * The dates of a recurrence in a span of time.
 * @param recurrence the recurrence
 * @param from the earliest date (wall time)
 * @param to the latest date
 * @param budget what may be computed; when it is used up the list is not complete
 * @returns the dates, ascending, the first date of the recurrence always among them when it lies in the span
 */
export function datesBetween(recurrence: Recurrence, from: number, to: number, budget: Budget): number[] {
  const { first, last } = recurrence;
  const dates = first >= from && first <= to ? [first] : [];
  walk(recurrence, from, Math.min(to, last), budget, (wall) => {
    dates.push(wall);
    return true;
  });
  return dates;
}

/**
 * How many dates every period has, when they all have the same number.
 * @param recurrence the recurrence
 * @returns the number, 0 when it differs
 */
function datesPerPeriod(recurrence: Recurrence): number {
  const { frequency, months, monthDays, yearDays, weeks, weekdays, positions, times } = recurrence;
  if (months.size + monthDays.size + yearDays.size + weeks.size + positions.size > 0) return 0;
  if (frequency === "WEEKLY") return weekdays.size * times.length;
  // Of the other frequencies only a daily rule gets here without a part that names days.
  return weekdays.size === 0 ? times.length : 0;
}

/**
 * The last date of a recurrence with a COUNT.
 * @param recurrence the recurrence
 * @param count how many dates it has, the first one included
 * @param budget what may be computed; beyond it only the first date is left
 * @returns the last date (wall time), Infinity when it is too far away to matter
 */
function lastOfCount(recurrence: Recurrence, count: number, budget: Budget): number {
  const { first, frequency } = recurrence;
  const allowed = Math.min(budget.left, COUNT_BUDGET);
  const own: Budget = { left: allowed };
  let remaining = count - 1;
  let last = remaining === 0 ? first : Infinity;
  const countTo = (from: number, to: number): void => {
    walk(recurrence, from, to, own, (wall) => {
      remaining -= 1;
      if (remaining === 0) last = wall;
      return remaining > 0;
    });
  };
  let from = first;
  const perPeriod = datesPerPeriod(recurrence);
  if (perPeriod > 0 && remaining > perPeriod) {
    // Only the first period can be incomplete: all others but the last are skipped.
    const second = periodOf(recurrence, Math.floor(first / DAY_MS)) + periodStep(recurrence);
    countTo(first, periodStart(frequency, second) * DAY_MS - 1);
    const skipped = Math.floor((remaining - 1) / perPeriod);
    remaining -= skipped * perPeriod;
    from = (second + skipped * periodStep(recurrence)) * DAY_MS;
  }
  if (remaining > 0 && from < COUNT_HORIZON) countTo(from, COUNT_HORIZON);
  budget.left -= allowed - own.left;
  return last === Infinity && own.left <= 0 ? first : last;
}
