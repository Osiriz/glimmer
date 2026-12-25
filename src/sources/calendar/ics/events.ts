/**
 * Turns the components of a file into events: dates and rules are read, versions of the same event are sorted out, and
 * what was changed or cancelled in a series is taken out of it.
 */

import { firstValueOf } from "./components";
import type { CalendarComponents, Properties, ZoneComponent } from "./components";
import { DAY_MS, dayNumber } from "./days";
import { plainText } from "./lines";
import type { ContentLine } from "./lines";
import { bindRule, parseRule } from "./recurrence";
import type { Budget, Recurrence } from "./recurrence";
import { parseDuration, parseMoment, parseOffset } from "./values";
import type { Duration, Moment } from "./values";
import { toEpoch, UTC, ZoneBook } from "./zones";
import type { Observance } from "./zones";

/** How an event ends: at a given time (then every repetition takes exactly as long) or after a duration. */
export type EventEnd = { readonly at: Moment } | { readonly after: Duration };

/** A date that was added to a series. */
export interface ExtraDate {
  readonly start: Moment;
  /** Null when it takes as long as the event itself. */
  readonly end: EventEnd | null;
}

/** Dates that were taken out of a series, in the ways they can be written. */
export interface Exceptions {
  /** The days of all of them, for a series of whole days. */
  readonly dates: Set<number>;
  /** Those without a time: they take out the whole day. */
  readonly days: Set<number>;
  /** Those without a time zone, as wall time. */
  readonly walls: Set<number>;
  /** Those with a time zone, as instants. */
  readonly epochs: Set<number>;
}

/** An event, ready to be expanded. */
export interface CalendarEvent {
  readonly title: string;
  readonly location: string;
  readonly start: Moment;
  readonly end: EventEnd;
  readonly recurrence: Recurrence | null;
  /** The UNTIL of the rule. */
  readonly until: Moment | null;
  readonly extras: readonly ExtraDate[];
  readonly exceptions: readonly Exceptions[];
}

/** One VEVENT: an event has one for itself and one for every date that was changed. */
interface Version {
  readonly sequence: number;
  readonly cancelled: boolean;
  /** The date of the series it replaces, null for the event itself. */
  readonly replaces: Moment | null;
  readonly event: CalendarEvent;
}

const NO_EXTRAS: readonly ExtraDate[] = [];
const NO_EXCEPTIONS: readonly Exceptions[] = [];
/** Exceptions outside these years are not kept: they can take out nothing that is ever shown. */
const EXCEPTIONS_FROM = dayNumber(1970, 1, 1) * DAY_MS;
const EXCEPTIONS_TO = dayNumber(2200, 1, 1) * DAY_MS;

/**
 * Read the events of a file.
 * @param components the parts of the file
 * @param budget what may be computed for its rules
 * @returns the events that take place, each series without the dates that were changed or cancelled
 */
export function readEvents(components: CalendarComponents, budget: Budget): CalendarEvent[] {
  const definitions = components.zones.map(({ id, observances }) => ({
    id,
    observances: readObservances(observances, budget),
  }));
  const zones = new ZoneBook(definitions, budget);
  const groups = new Map<string, Version[]>();
  components.events.forEach((properties, index) => {
    const version = readVersion(properties, zones, budget);
    if (version === null) return;
    // An event without an identity has nothing to do with any other one.
    const id = firstValueOf(properties, "UID").trim() || `\n${index}`;
    const group = groups.get(id);
    if (group === undefined) groups.set(id, [version]);
    else group.push(version);
  });
  return [...groups.values()].flatMap(eventsOf);
}

/**
 * Read the parts of a VTIMEZONE.
 * @param observances the STANDARD and DAYLIGHT components
 * @param budget what may be computed for their rules
 * @returns the parts that are complete
 */
function readObservances(observances: ZoneComponent["observances"], budget: Budget): Observance[] {
  return observances.flatMap((properties) => {
    const start = parseMoment(firstValueOf(properties, "DTSTART"), null, UTC);
    const offsetTo = parseOffset(firstValueOf(properties, "TZOFFSETTO"));
    if (start === null || offsetTo === null) return [];
    const offsetFrom = parseOffset(firstValueOf(properties, "TZOFFSETFROM")) ?? offsetTo;
    const rule = parseRule(firstValueOf(properties, "RRULE"));
    const until = parseMoment(rule?.until ?? "", null, UTC);
    return {
      start: start.wall,
      dates: momentsOf(properties.get("RDATE"), () => null).map(({ wall }) => wall),
      recurrence: rule && bindRule(rule, start.wall, false, budget),
      until: until === null ? Infinity : until.wall,
      offsetFrom,
      offsetTo,
    };
  });
}

/**
 * Read the dates of a line that may hold several and may be repeated.
 * @param lines the lines
 * @param zoneOf finds the zone of a line
 * @returns the dates that can be read
 */
function momentsOf(
  lines: readonly ContentLine[] | undefined,
  zoneOf: (line: ContentLine) => Moment["zone"],
): Moment[] {
  const moments: Moment[] = [];
  for (const line of lines ?? []) {
    const zone = zoneOf(line);
    for (const text of line.value.split(",")) {
      const moment = parseMoment(text, zone, UTC);
      if (moment !== null) moments.push(moment);
    }
  }
  return moments;
}

/**
 * Read a VEVENT.
 * @param properties its lines
 * @param zones the zones of the file
 * @param budget what may be computed for its rule
 * @returns the event, or null when it has no readable beginning
 */
function readVersion(properties: Properties, zones: ZoneBook, budget: Budget): Version | null {
  const zoneOf = (line: ContentLine): Moment["zone"] => {
    const id = line.parameters.get("TZID");
    return id === undefined ? null : zones.zoneOf(id);
  };
  const [start] = momentsOf(properties.get("DTSTART"), zoneOf);
  if (start === undefined) return null;
  const [replaces = null] = momentsOf(properties.get("RECURRENCE-ID"), zoneOf);
  const [end] = momentsOf(properties.get("DTEND"), zoneOf);
  // A changed date is one date: a rule that was copied along with it is not meant.
  const rule = replaces === null ? parseRule(firstValueOf(properties, "RRULE")) : null;
  const until = parseMoment(rule?.until ?? "", null, UTC);
  // Without its end an ended series would go on for ever: such a rule is as good as unreadable.
  const usable = rule !== null && (rule.until === null || until !== null) ? rule : null;
  const exceptions = properties.has("EXDATE")
    ? [readExceptions(momentsOf(properties.get("EXDATE"), zoneOf))]
    : [];
  return {
    sequence: Number.parseInt(firstValueOf(properties, "SEQUENCE"), 10) || 0,
    cancelled: firstValueOf(properties, "STATUS").trim().toUpperCase() === "CANCELLED",
    replaces,
    event: {
      title: plainText(firstValueOf(properties, "SUMMARY")),
      location: plainText(firstValueOf(properties, "LOCATION")),
      start,
      end: endOf(start, end, parseDuration(firstValueOf(properties, "DURATION"))),
      recurrence: usable && bindRule(usable, start.wall, start.day, budget),
      until,
      extras: replaces === null ? readExtras(properties.get("RDATE"), zoneOf) : NO_EXTRAS,
      exceptions: exceptions.length === 0 ? NO_EXCEPTIONS : exceptions,
    },
  };
}

/**
 * How an event ends. Without a usable end a date takes one day and a time takes no time.
 * @param start its beginning
 * @param end its DTEND
 * @param duration its DURATION
 * @returns the end, not before the beginning
 */
function endOf(start: Moment, end: Moment | undefined, duration: Duration | null): EventEnd {
  if (start.day) {
    const length = end === undefined ? lengthOf(duration) : end.wall - start.wall;
    return { after: { days: Math.max(1, Math.ceil(length / DAY_MS)), ms: 0 } };
  }
  // The clocks of two zones can be a day apart, so only the expansion can compare them.
  if (end !== undefined) return { at: end };
  return { after: duration ?? { days: 0, ms: 0 } };
}

/**
 * The length of a duration, a day counted as 24 hours.
 * @param duration the duration, null for none
 * @returns the length in milliseconds
 */
function lengthOf(duration: Duration | null): number {
  return duration === null ? 0 : duration.days * DAY_MS + duration.ms;
}

/**
 * How far an event reaches on the wall clock, roughly.
 * @param start its beginning
 * @param end its end
 * @returns the length in milliseconds, at least 0
 */
export function reachOf(start: Moment, end: EventEnd): number {
  return "at" in end ? Math.max(0, end.at.wall - start.wall) : lengthOf(end.after);
}

/**
 * Read the dates that were added to a series.
 * @param lines the RDATE lines
 * @param zoneOf finds the zone of a line
 * @returns the dates; one given as a period has its own end
 */
function readExtras(
  lines: readonly ContentLine[] | undefined,
  zoneOf: (line: ContentLine) => Moment["zone"],
): readonly ExtraDate[] {
  if (lines === undefined) return NO_EXTRAS;
  const extras: ExtraDate[] = [];
  for (const line of lines) {
    const zone = zoneOf(line);
    for (const text of line.value.split(",")) {
      const slash = text.indexOf("/");
      const start = parseMoment(slash === -1 ? text : text.slice(0, slash), zone, UTC);
      if (start === null) continue;
      const endText = slash === -1 ? "" : text.slice(slash + 1);
      const at = parseMoment(endText, zone, UTC);
      const after = parseDuration(endText);
      extras.push({ start, end: at === null ? after && { after } : { at } });
    }
  }
  return extras;
}

/**
 * Sort exceptions by the way they are written.
 * @param moments the dates
 * @returns the exceptions
 */
function readExceptions(moments: readonly Moment[]): Exceptions {
  const exceptions: Exceptions = { dates: new Set(), days: new Set(), walls: new Set(), epochs: new Set() };
  for (const { wall, day, zone } of moments) {
    if (wall < EXCEPTIONS_FROM || wall > EXCEPTIONS_TO) continue;
    exceptions.dates.add(Math.floor(wall / DAY_MS));
    if (day) exceptions.days.add(wall / DAY_MS);
    else if (zone === null) exceptions.walls.add(wall);
    else exceptions.epochs.add(toEpoch(zone, wall));
  }
  return exceptions;
}

/**
 * The events that remain of all versions with one identity. The highest SEQUENCE counts, of equal ones the last. Some
 * programs give every event of a file the same identity: events of the same SEQUENCE are all kept when their beginning
 * or title differs.
 * @param versions the versions, at least one
 * @returns the events that take place
 */
function eventsOf(versions: readonly Version[]): CalendarEvent[] {
  if (versions.length === 1) return versions.flatMap(({ cancelled, event }) => (cancelled ? [] : [event]));
  let highest = -Infinity;
  const changes = new Map<string, Version>();
  const replaced: Moment[] = [];
  for (const version of versions) {
    if (version.replaces === null) {
      highest = Math.max(highest, version.sequence);
      continue;
    }
    replaced.push(version.replaces);
    const key = keyOf(version.replaces);
    const known = changes.get(key);
    if (known === undefined || version.sequence >= known.sequence) changes.set(key, version);
  }
  const mains = new Map<string, Version>();
  for (const version of versions) {
    if (version.replaces === null && version.sequence === highest) {
      mains.set(`${keyOf(version.event.start)} ${version.event.title}`, version);
    }
  }
  const kept = [...mains.values()].filter(({ cancelled }) => !cancelled);
  // A cancelled series takes its changed dates with it.
  if (mains.size > 0 && kept.length === 0) return [];
  const exceptions = readExceptions(replaced);
  return [
    ...kept.map(({ event }) => ({ ...event, exceptions: [...event.exceptions, exceptions] })),
    ...[...changes.values()].flatMap(({ cancelled, event }) => (cancelled ? [] : [event])),
  ];
}

/**
 * A key under which equal moments meet.
 * @param moment the moment
 * @returns the key
 */
function keyOf(moment: Moment): string {
  const { wall, day, zone } = moment;
  if (day) return `day ${wall}`;
  return zone === null ? `wall ${wall}` : `epoch ${toEpoch(zone, wall)}`;
}
