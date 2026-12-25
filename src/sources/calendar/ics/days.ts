/**
 * Calendar arithmetic on day numbers (days since 1970-01-01) in the Gregorian calendar, for every year including those
 * below 100, which `Date.UTC` moves into the 20th century.
 */

/** A day in milliseconds. */
export const DAY_MS = 86_400_000;

/** A date of the calendar. */
export interface CivilDay {
  readonly year: number;
  /** 1 to 12. */
  readonly month: number;
  /** 1 to 31. */
  readonly day: number;
}

/** Days in 400 years, after which the calendar repeats. */
const ERA_DAYS = 146_097;
/** Days from 0000-03-01 to 1970-01-01. */
const EPOCH_OFFSET = 719_468;

/**
 * The number of a date. The year is counted from March, so that the leap day is its last day.
 * @param year the year
 * @param month 1 to 12
 * @param day the day of the month
 * @returns the days since 1970-01-01, negative before it
 */
export function dayNumber(year: number, month: number, day: number): number {
  const marchYear = month > 2 ? year : year - 1;
  const era = Math.floor(marchYear / 400);
  const yearOfEra = marchYear - era * 400;
  const dayOfYear = Math.floor((153 * ((month + 9) % 12) + 2) / 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * ERA_DAYS + dayOfEra - EPOCH_OFFSET;
}

/**
 * The date of a day number.
 * @param number the days since 1970-01-01
 * @returns the date
 */
export function civilDay(number: number): CivilDay {
  const shifted = number + EPOCH_OFFSET;
  const era = Math.floor(shifted / ERA_DAYS);
  const dayOfEra = shifted - era * ERA_DAYS;
  const yearOfEra = Math.floor(
    (dayOfEra -
      Math.floor(dayOfEra / 1460) +
      Math.floor(dayOfEra / 36_524) -
      Math.floor(dayOfEra / 146_096)) /
      365,
  );
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const marchMonth = Math.floor((5 * dayOfYear + 2) / 153);
  const month = ((marchMonth + 2) % 12) + 1;
  return {
    year: yearOfEra + era * 400 + (month > 2 ? 0 : 1),
    month,
    day: dayOfYear - Math.floor((153 * marchMonth + 2) / 5) + 1,
  };
}

/**
 * The day of the week.
 * @param number a day number
 * @returns 0 (Sunday) to 6 (Saturday)
 */
export function weekdayOf(number: number): number {
  return (((number + 4) % 7) + 7) % 7;
}

/**
 * The first day of the week a day belongs to.
 * @param number a day number
 * @param weekStart the weekday a week begins with, 0 (Sunday) to 6
 * @returns the day number of the first day of that week
 */
export function weekStartOf(number: number, weekStart: number): number {
  return number - ((weekdayOf(number) - weekStart + 7) % 7);
}

/**
 * The length of a year.
 * @param year the year
 * @returns 365 or 366
 */
export function daysInYear(year: number): number {
  return dayNumber(year + 1, 1, 1) - dayNumber(year, 1, 1);
}

/**
 * The length of a month.
 * @param year the year
 * @param month 1 to 12
 * @returns 28 to 31
 */
export function daysInMonth(year: number, month: number): number {
  if (month === 2) return daysInYear(year) - 337;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}
