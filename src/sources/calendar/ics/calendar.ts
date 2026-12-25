/**
 * Reader for iCalendar files (RFC 5545): the events of the next days out of a file of any program.
 *
 * It is built for hostile input like the feed reader: every pass over the text is linear, the number of events and
 * zones is bounded, and what rules may cost is counted (`Budget`). A series is expanded from the beginning of the
 * asked span, not from its first date.
 *
 * Known limits: a changed date with RANGE=THISANDFUTURE changes that one date only, of several RRULE lines the first
 * counts, and EXRULE (dropped by the standard) is ignored.
 *
 * Free of Electron, DOM and Node modules.
 */

import { readComponents } from "./components";
import { DAY_MS } from "./days";
import { reachOf, readEvents } from "./events";
import type { CalendarEvent, EventEnd } from "./events";
import { datesBetween } from "./recurrence";
import type { Budget } from "./recurrence";
import type { Occurrence } from "./types";
import type { Moment } from "./values";
import { hostZone, toEpoch, toWall } from "./zones";
import type { Zone } from "./zones";

export { decodeCalendarBytes } from "./lines";

/** A calendar that was read; its events can be expanded again and again. */
export interface ParsedCalendar {
  /** The name it gives itself. */
  readonly name: string | null;
  readonly events: readonly CalendarEvent[];
}

/** The span of time events are looked for in. */
export interface CalendarRange {
  /** Events that end after this instant (ms) count. */
  readonly from: number;
  /** Events that begin before this instant (ms) count. */
  readonly to: number;
  /** The IANA time zone of dates and of times without a zone. */
  readonly zone: string;
  /** The most events. */
  readonly limit: number;
}

/** What the rules of one file may cost when it is read, and what one expansion may cost. */
const PARSE_BUDGET = 2_000_000;
const EXPAND_BUDGET = 5_000_000;
/** Wall time and instant differ by less than a day, and so do the clocks an event begins and ends on. */
const SLACK_MS = 2 * DAY_MS;

/**
 * Read a calendar.
 * @param text the file
 * @returns the calendar, also when it has no events
 * @throws CalendarParseError when it is no calendar or has too many events
 */
export function parseCalendar(text: string): ParsedCalendar {
  const components = readComponents(text);
  return { name: components.name, events: readEvents(components, { left: PARSE_BUDGET }) };
}

/**
 * The next events of a calendar.
 * @param calendar the calendar
 * @param range the span of time, the zone and the most events
 * @returns the events sorted by their beginning; at the same time whole days come first, then the title decides
 */
export function upcomingEvents(calendar: ParsedCalendar, range: CalendarRange): Occurrence[] {
  const expansion = new Expansion(range);
  for (const event of calendar.events) expansion.add(event);
  return expansion.result();
}

/**
 * The order of the events.
 * @param a an event
 * @param b another event
 * @returns negative when the first comes first
 */
function compareOccurrences(a: Occurrence, b: Occurrence): number {
  if (a.start !== b.start) return a.start - b.start;
  if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
  if (a.title === b.title) return a.end - b.end;
  return a.title < b.title ? -1 : 1;
}

/** Collects the dates of all events and keeps only the first ones. */
class Expansion {
  private readonly from: number;
  private to: number;
  private readonly limit: number;
  private readonly host: Zone;
  private readonly budget: Budget = { left: EXPAND_BUDGET };
  private found: Occurrence[] = [];

  /** @param range the span of time, the zone and the most events */
  constructor(range: CalendarRange) {
    this.from = range.from;
    this.to = range.to;
    this.limit = range.limit;
    this.host = hostZone(range.zone);
  }

  /** @returns the first events, sorted */
  result(): Occurrence[] {
    this.cut();
    return this.found;
  }

  /** @param event an event whose dates in the span are added */
  add(event: CalendarEvent): void {
    const { start, extras } = event;
    const zone = start.zone ?? this.host;
    const seen = new Set<number>();
    for (const wall of this.wallsOf(event)) this.addDate(event, event.end, wall, toEpoch(zone, wall), seen);
    for (const extra of extras) {
      const end = extra.end ?? event.end;
      if (!this.isNear(extra.start.wall, reachOf(extra.start, end))) continue;
      const wall = this.wallOfExtra(start, extra.start);
      this.addDate(event, end, wall, toEpoch(zone, wall), seen);
    }
  }

  /**
   * The wall time of an added date on the clock of its series.
   * @param start the beginning of the series
   * @param extra the added date
   * @returns the wall time; a date without a time has the time of the series
   */
  private wallOfExtra(start: Moment, extra: Moment): number {
    if (start.day) return Math.floor(extra.wall / DAY_MS) * DAY_MS;
    if (extra.day) return extra.wall + start.wall - Math.floor(start.wall / DAY_MS) * DAY_MS;
    if (extra.zone === null || extra.zone === start.zone) return extra.wall;
    return toWall(start.zone ?? this.host, toEpoch(extra.zone, extra.wall));
  }

  /**
   * Whether something can lie in the span, judged by the wall time alone.
   * @param wall the wall time of its beginning
   * @param reach how long it takes
   * @returns false when it certainly does not
   */
  private isNear(wall: number, reach: number): boolean {
    return wall + reach + SLACK_MS >= this.from && wall - SLACK_MS <= this.to;
  }

  /**
   * The dates of an event by its rule.
   * @param event the event
   * @returns the wall times near the span
   */
  private wallsOf(event: CalendarEvent): number[] {
    const { start, end, recurrence, until } = event;
    const reach = reachOf(start, end);
    if (recurrence === null) return this.isNear(start.wall, reach) ? [start.wall] : [];
    const latest = Math.min(this.to, until === null ? Infinity : Math.max(until.wall, start.wall)) + SLACK_MS;
    const walls = datesBetween(recurrence, this.from - reach - SLACK_MS, latest, this.budget);
    if (until === null) return walls;
    return walls.filter((wall) => wall === start.wall || this.isBeforeEnd(wall, start, until));
  }

  /**
   * Whether the UNTIL of a rule allows a date.
   * @param wall the wall time of the date
   * @param start the beginning of the series
   * @param until the last possible date
   * @returns true when it does
   */
  private isBeforeEnd(wall: number, start: Moment, until: Moment): boolean {
    if (start.day || until.day) return Math.floor(wall / DAY_MS) <= Math.floor(until.wall / DAY_MS);
    if (until.zone === null) return wall <= until.wall;
    return toEpoch(start.zone ?? this.host, wall) <= until.wall;
  }

  /**
   * Add one date of an event unless it was taken out, is known already or lies outside the span.
   * @param event the event
   * @param end its end or that of this date
   * @param wall the wall time of the beginning
   * @param start the instant of the beginning
   * @param seen the beginnings of this event so far
   */
  private addDate(event: CalendarEvent, end: EventEnd, wall: number, start: number, seen: Set<number>): void {
    if (start >= this.to || seen.has(start)) return;
    seen.add(start);
    if (isTakenOut(event, wall, start)) return;
    const until = Math.max(start, this.endOf(event, end, wall, start));
    if (until <= this.from && start < this.from) return;
    this.found.push({
      title: event.title,
      location: event.location,
      allDay: event.start.day,
      start,
      end: until,
    });
    if (this.found.length >= 2 * this.limit + 1000) this.cut();
  }

  /**
   * The end of one date.
   * @param event the event
   * @param end its end or that of this date
   * @param wall the wall time of the beginning
   * @param start the instant of the beginning
   * @returns the instant it ends
   */
  private endOf(event: CalendarEvent, end: EventEnd, wall: number, start: number): number {
    const zone = event.start.zone ?? this.host;
    if ("after" in end) {
      const { days, ms } = end.after;
      return (days === 0 ? start : toEpoch(zone, wall + days * DAY_MS)) + ms;
    }
    const at = toEpoch(end.at.zone ?? zone, end.at.wall);
    // The end of a period is the end of that date; the end of the event tells how long every date takes.
    return end === event.end ? at - toEpoch(zone, event.start.wall) + start : at;
  }

  /** Forget everything behind the first events: later ones cannot come before them any more. */
  private cut(): void {
    this.found = this.found.toSorted(compareOccurrences).slice(0, Math.max(0, this.limit));
    const last = this.found.at(-1);
    if (last !== undefined && this.found.length >= this.limit) this.to = Math.min(this.to, last.start + 1);
  }
}

/**
 * Whether a date was taken out of its series.
 * @param event the event
 * @param wall the wall time of the date
 * @param start its instant
 * @returns true when it was
 */
function isTakenOut(event: CalendarEvent, wall: number, start: number): boolean {
  const day = Math.floor(wall / DAY_MS);
  return event.exceptions.some(({ dates, days, walls, epochs }) =>
    event.start.day ? dates.has(day) : days.has(day) || walls.has(wall) || epochs.has(start),
  );
}
