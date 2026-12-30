/**
 * View model of the Clock card: everything the template writes into the page (the texts, the widths
 * of the bars and the two accent colours) computed from the card and the current time, DOM- and
 * zod-free so it is unit-tested in Node and the template page does not bundle the schemas.
 *
 * Everything depends on the current time: the page evaluates this on a timer and only repaints
 * when the result changed. Dates and times are those of this PC (local time zone, 24 hour clock).
 */

import { ROUND_TRACK, tickPath } from "../../sourcekit/roundShapes";
import type { RoundStroke } from "../../sourcekit/roundShapes";
import type { ClockCard, ClockStyle } from "./model";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

const SECONDS_PER_DAY = 86_400;
const MS_PER_DAY = SECONDS_PER_DAY * 1000;

/** What the page writes. */
export interface ClockView {
  /** The two accent colours (the page turns them into CSS colours). */
  readonly style: ClockStyle;
  /** Show only the date, the time and the seconds bar (no calendar week, no lower tiles). */
  readonly minimal: boolean;
  /** "Thu · 10 Dec 2026" (the page sets it in capitals; the short weekday keeps the line in one piece at a large size). */
  readonly dateText: string;
  /** "CW 50": the ISO calendar week. */
  readonly weekText: string;
  /** "10:13". */
  readonly hoursMinutes: string;
  /** "37". */
  readonly seconds: string;
  /** Fill of the seconds bar, for example "61.7%". */
  readonly secondsPercent: string;
  /** Share of the day that has passed: the text of the tile and the fill of its bar, "42.6%". */
  readonly dayPercent: string;
  /** "Day 344": the number of the day in the year. */
  readonly yearDayText: string;
  /** Share of the year that has passed: the text of the tile and the fill of its bar, "94.2%". */
  readonly yearPercent: string;
  /** "18:13": the time in UTC. */
  readonly utcText: string;
  /** Seconds since 1 January 1970 (UTC). */
  readonly unixText: string;
}

/**
 * A number with at least two digits.
 * @param value a non-negative whole number
 * @returns for example "07" or "37"
 */
function twoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * A share as a percentage with one decimal.
 * @param share the share, 0 to 1 (values outside are cut to that range)
 * @returns for example "42.6%"
 */
function percent(share: number): string {
  return `${(Math.min(1, Math.max(0, share)) * 100).toFixed(1)}%`;
}

/**
 * The number of a day in its year, counted by calendar dates (a day with a clock change still
 * counts once).
 * @param date the moment, in local time
 * @returns 1 for 1 January
 */
function dayOfYear(date: Date): number {
  const today = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((today - Date.UTC(date.getFullYear(), 0, 1)) / MS_PER_DAY) + 1;
}

/**
 * The ISO 8601 calendar week (weeks start on Monday, week 1 holds the first Thursday of the year).
 * @param date the moment, in local time
 * @returns 1 to 53
 */
export function isoWeek(date: Date): number {
  const day = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  // The Thursday of this week decides which year the week belongs to.
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
  const yearStart = Date.UTC(day.getUTCFullYear(), 0, 1);
  return Math.ceil(((day.getTime() - yearStart) / MS_PER_DAY + 1) / 7);
}

/** The parts of the round view that are not in the normal one. */
export interface RoundClock {
  /** "Thu · 10 Dec": the date without the year. */
  readonly dateText: string;
  /** The 60 ticks of the rim: the seconds that have passed are lit, every fifth is longer. */
  readonly ticks: readonly RoundStroke[];
}

/**
 * The round view of the clock (the same for the full and the minimal setting: week and lower tiles are left out on a
 * round display anyway).
 * @param view the view model
 * @returns the date and the ticks
 */
export function buildRoundClock(view: ClockView): RoundClock {
  const seconds = Number(view.seconds);
  return {
    dateText: view.dateText.replace(/ \d{4}$/, ""),
    ticks: Array.from({ length: 60 }, (_, i) => {
      const big = i % 5 === 0;
      return {
        d: tickPath(i * 6, big ? 206 : 214, 230),
        width: big ? 6 : 4,
        // The colours run from the primary accent to the second one of its gradient.
        color:
          i < seconds
            ? `color-mix(in srgb, var(--primary-2) ${Math.round((i / 59) * 100)}%, var(--primary))`
            : ROUND_TRACK,
      };
    }),
  };
}

/**
 * Everything the page shows at a given time.
 * @param card the card (the look)
 * @param nowMs the current time in epoch ms
 * @returns the view model
 */
export function buildClockView(card: ClockCard, nowMs: number): ClockView {
  const now = new Date(nowMs);
  const seconds = now.getSeconds();
  const secondOfDay = now.getHours() * 3600 + now.getMinutes() * 60 + seconds;
  const yearStart = new Date(now.getFullYear(), 0, 1).getTime();
  const yearEnd = new Date(now.getFullYear() + 1, 0, 1).getTime();
  return {
    style: card.style,
    minimal: card.minimal,
    dateText: `${WEEKDAYS[now.getDay()]} · ${now.getDate()} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`,
    weekText: `CW ${isoWeek(now)}`,
    hoursMinutes: `${twoDigits(now.getHours())}:${twoDigits(now.getMinutes())}`,
    seconds: twoDigits(seconds),
    secondsPercent: percent(seconds / 60),
    dayPercent: percent(secondOfDay / SECONDS_PER_DAY),
    yearDayText: `Day ${dayOfYear(now)}`,
    yearPercent: percent((nowMs - yearStart) / (yearEnd - yearStart)),
    utcText: `${twoDigits(now.getUTCHours())}:${twoDigits(now.getUTCMinutes())}`,
    unixText: String(Math.floor(nowMs / 1000)),
  };
}
