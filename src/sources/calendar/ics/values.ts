/** The date, duration and offset values of iCalendar (RFC 5545, section 3.3). */

import { DAY_MS, dayNumber, daysInMonth } from "./days";
import type { Zone } from "./zones";

/** A date or a date with a time, as written. */
export interface Moment {
  /** What a clock on the wall shows, as if that clock ran on UTC. */
  readonly wall: number;
  /** A date without a time. */
  readonly day: boolean;
  /** The time zone it is written in, null when it has none (a date, a floating time, an unknown zone). */
  readonly zone: Zone | null;
}

/** How long something takes: days of the calendar first, then exact time. */
export interface Duration {
  readonly days: number;
  readonly ms: number;
}

/** The three forms of a time value: `20261225`, `20261225T093000`, `20261225T083000Z`. */
const MOMENT_PATTERN = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/i;
const DURATION_PATTERN =
  /^([+-]?)P(?:(\d{1,6})W)?(?:(\d{1,6})D)?(?:T(?:(\d{1,8})H)?(?:(\d{1,8})M)?(?:(\d{1,10})S)?)?$/i;
const OFFSET_PATTERN = /^([+-])(\d{2})(\d{2})(\d{2})?$/;

/**
 * Read a DATE or DATE-TIME.
 * @param text the value
 * @param zone the time zone of its TZID, null without one
 * @param utc the zone of a value that ends in Z
 * @returns the moment, or null when it is no date of the calendar
 */
export function parseMoment(text: string, zone: Zone | null, utc: Zone): Moment | null {
  const match = MOMENT_PATTERN.exec(text.trim());
  if (match === null) return null;
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map((digits) => Number(digits ?? 0));
  const date = validDay(Number(year), Number(month), Number(day));
  if (date === null) return null;
  if (match[4] === undefined) return { wall: date * DAY_MS, day: true, zone: null };
  if (Number(hour) > 23 || Number(minute) > 59 || Number(second) > 60) return null;
  // A leap second counts as the second before it.
  const time = (Number(hour) * 60 + Number(minute)) * 60 + Math.min(Number(second), 59);
  return { wall: date * DAY_MS + time * 1000, day: false, zone: match[7] === undefined ? zone : utc };
}

/**
 * The number of a date.
 * @param year the year
 * @param month the month
 * @param day the day
 * @returns its day number, or null when there is no such date
 */
function validDay(year: number, month: number, day: number): number | null {
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return dayNumber(year, month, day);
}

/**
 * Read a DURATION.
 * @param text the value, `P1DT2H`
 * @returns the duration, nothing for a negative one, or null when it is none
 */
export function parseDuration(text: string): Duration | null {
  const match = DURATION_PATTERN.exec(text.trim());
  if (match === null) return null;
  if (match[1] === "-") return { days: 0, ms: 0 };
  const [weeks, days, hours, minutes, seconds] = match.slice(2).map((digits) => Number(digits ?? 0));
  return {
    days: Number(weeks) * 7 + Number(days),
    ms: ((Number(hours) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000,
  };
}

/**
 * Read a UTC-OFFSET.
 * @param text the value, `+0100`
 * @returns the offset in milliseconds, or null when it is none
 */
export function parseOffset(text: string): number | null {
  const match = OFFSET_PATTERN.exec(text.trim());
  if (match === null) return null;
  const seconds = (Number(match[2]) * 60 + Number(match[3])) * 60 + Number(match[4] ?? 0);
  return (match[1] === "-" ? -seconds : seconds) * 1000;
}
