/**
 * Turns the dates of all calendars into the card: the next events in the order they take place, as days and times of the
 * host's time zone, and when the card has to be made again (an event begins or ends, a new day).
 */

import { DAY_MS } from "../ics/days";
import type { Occurrence } from "../ics/types";
import { hostZone, toEpoch, toWall } from "../ics/zones";
import { CALENDAR_MAX_ENTRIES } from "../model";
import type { CalendarAgenda, CalendarEvent } from "../model";

/** One date and the calendar it is from. */
export interface AgendaItem {
  readonly occurrence: Occurrence;
  readonly calendar: string;
}

/** Years outside of these have no four digits; a broken event may last longer. */
const EARLIEST = Date.UTC(1000, 0, 2);
const LATEST = Date.UTC(9999, 11, 30);

/** A moment on the clock of a time zone. */
interface LocalMoment {
  readonly day: string;
  readonly time: string;
}

/**
 * Reads moments in a time zone.
 * @param zone the IANA name of the zone
 * @returns the function that gives the day and the time of a moment
 */
export function localClock(zone: string): (ms: number) => LocalMoment {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return (ms) => {
    const clamped = Math.min(LATEST, Math.max(EARLIEST, ms));
    const part = Object.fromEntries(format.formatToParts(clamped).map(({ type, value }) => [type, value]));
    return {
      day: `${part["year"]}-${part["month"]}-${part["day"]}`,
      time: `${part["hour"]}:${part["minute"]}`,
    };
  };
}

/**
 * Put the dates in order: by their start, at the same start the whole days first, then by title. Whole days that began
 * before today (holidays, a trip) come after today and tomorrow: they would hide for weeks what is next.
 * @param today the instant today began
 * @param dayAfterTomorrow the instant the day after tomorrow begins
 * @returns the order for a sort
 */
function inOrder(today: number, dayAfterTomorrow: number): (a: AgendaItem, b: AgendaItem) => number {
  const rank = ({ allDay, start }: Occurrence): number =>
    allDay && start < today ? dayAfterTomorrow - 1 : start;
  return ({ occurrence: a }, { occurrence: b }) =>
    rank(a) - rank(b) ||
    Number(b.allDay) - Number(a.allDay) ||
    (a.title < b.title ? -1 : a.title > b.title ? 1 : 0);
}

/**
 * Finds the beginning of a day; a day in which the clocks change has 23 or 25 hours.
 * @param now the current time in milliseconds
 * @param zone the IANA name of the zone
 * @returns the function that gives the instant at which the day so many days after today begins
 */
function daysFrom(now: number, zone: string): (days: number) => number {
  const rules = hostZone(zone);
  const today = Math.floor(toWall(rules, now) / DAY_MS);
  return (days) => toEpoch(rules, (today + days) * DAY_MS);
}

/** The card and when it is out of date. */
export interface BuiltAgenda {
  readonly body: CalendarAgenda | null;
  /** Milliseconds until something on the card changes without a request. */
  readonly changesIn: number;
}

/**
 * Build the card of the next events.
 * @param items the dates of all calendars that are not over
 * @param now the current time in milliseconds
 * @param zone the time zone of the host
 * @param status how many calendars there are and whether one of them may be out of date
 * @returns the card body, null without an event, and when it changes
 */
export function buildAgenda(
  items: readonly AgendaItem[],
  now: number,
  zone: string,
  status: Pick<CalendarAgenda, "calendars" | "stale">,
): BuiltAgenda {
  const at = localClock(zone);
  const today = at(now);
  const beginning = daysFrom(now, zone);
  let changesIn = beginning(1) - now;
  const shown = items.toSorted(inOrder(beginning(0), beginning(2))).slice(0, CALENDAR_MAX_ENTRIES);
  const events = shown.map(({ occurrence, calendar }): CalendarEvent => {
    const { title, location, allDay, start, end } = occurrence;
    for (const moment of [start, end]) if (moment > now) changesIn = Math.min(changesIn, moment - now);
    const first = at(start);
    // The end is not part of the event: one that ends at midnight does not take place on the next day.
    const last = end > start ? at(end - 1) : first;
    return {
      title,
      location,
      calendar,
      startDay: first.day,
      endDay: last.day,
      startTime: allDay ? null : first.time,
      endTime: allDay ? null : at(end).time,
      running: start <= now && now < end,
    };
  });
  return {
    body: events.length === 0 ? null : { kind: "agenda", today: today.day, events, ...status },
    changesIn,
  };
}
