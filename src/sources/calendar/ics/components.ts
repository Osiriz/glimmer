/**
 * Takes an iCalendar file apart into the components this source needs: the name of the calendar, the events and the
 * time zones. Tasks, journals, alarms and unknown components are passed over with everything in them.
 */

import { nameOf, plainText, readLine, unfoldedLines } from "./lines";
import type { ContentLine } from "./lines";
import { CalendarParseError } from "./types";

/** The lines of a component by their name. */
export type Properties = ReadonlyMap<string, readonly ContentLine[]>;

/** A VTIMEZONE. */
export interface ZoneComponent {
  readonly id: string;
  /** Its STANDARD and DAYLIGHT parts. */
  readonly observances: readonly Properties[];
}

/** What a file holds. */
export interface CalendarComponents {
  readonly name: string | null;
  readonly events: readonly Properties[];
  readonly zones: readonly ZoneComponent[];
}

/** The most events in one file. */
export const MAX_EVENTS = 50_000;
/** Components open at the same time; the format needs four, and nothing below the limit is of interest. */
const MAX_DEPTH = 32;

/** The components that are read, each with the only place it may stand in and the lines that matter. */
const COMPONENTS: ReadonlyMap<string, { parent: string; lines: ReadonlySet<string> }> = new Map([
  ["VCALENDAR", { parent: "", lines: new Set(["X-WR-CALNAME", "NAME"]) }],
  [
    "VEVENT",
    {
      parent: "VCALENDAR",
      lines: new Set([
        "UID",
        "SEQUENCE",
        "STATUS",
        "SUMMARY",
        "LOCATION",
        "DTSTART",
        "DTEND",
        "DURATION",
        "RRULE",
        "RDATE",
        "EXDATE",
        "RECURRENCE-ID",
      ]),
    },
  ],
  ["VTIMEZONE", { parent: "VCALENDAR", lines: new Set(["TZID"]) }],
  ...["STANDARD", "DAYLIGHT"].map(
    (name) =>
      [
        name,
        {
          parent: "VTIMEZONE",
          lines: new Set(["DTSTART", "TZOFFSETFROM", "TZOFFSETTO", "RRULE", "RDATE"]),
        },
      ] as const,
  ),
]);

/** A component whose END has not come yet. */
interface OpenComponent {
  readonly name: string;
  /** The lines that matter, null in a component that is passed over. */
  readonly wanted: ReadonlySet<string> | null;
  readonly properties: Map<string, ContentLine[]>;
}

/**
 * Take a file apart. A component that is never closed is dropped; closing or repeating an outer one ends it.
 * @param text the file
 * @returns its parts
 * @throws CalendarParseError "not-calendar" without a VCALENDAR, "too-many-events" beyond MAX_EVENTS
 */
export function readComponents(text: string): CalendarComponents {
  const events: Properties[] = [];
  const zones: ZoneComponent[] = [];
  const names = new Map<string, string>();
  let observances: Properties[] = [];
  let begun = 0;
  let isCalendar = false;
  const stack: OpenComponent[] = [];

  const closeTo = (name: string): OpenComponent | undefined => {
    const index = stack.findLastIndex((component) => component.name === name);
    return index === -1 ? undefined : stack.splice(index)[0];
  };
  const begin = (name: string): void => {
    // No component holds another one of its own kind.
    closeTo(name);
    if (stack.length >= MAX_DEPTH) return;
    const known = COMPONENTS.get(name);
    const wanted = known?.parent === (stack.at(-1)?.name ?? "") ? known.lines : null;
    if (wanted !== null && name === "VCALENDAR") isCalendar = true;
    if (wanted !== null && name === "VTIMEZONE") observances = [];
    if (wanted !== null && name === "VEVENT") {
      begun += 1;
      if (begun > MAX_EVENTS) throw new CalendarParseError("too-many-events");
    }
    stack.push({ name, wanted, properties: new Map() });
  };
  const end = (name: string): void => {
    const closed = closeTo(name);
    if (closed === undefined || closed.wanted === null) return;
    if (name === "VEVENT") events.push(closed.properties);
    if (name === "STANDARD" || name === "DAYLIGHT") observances.push(closed.properties);
    if (name === "VTIMEZONE") {
      zones.push({ id: firstValueOf(closed.properties, "TZID").trim(), observances });
    }
  };

  for (const content of unfoldedLines(text)) {
    const name = nameOf(content);
    const current = stack.at(-1);
    if (name !== "BEGIN" && name !== "END" && !current?.wanted?.has(name)) continue;
    const line = readLine(content);
    if (line === null) continue;
    if (name === "BEGIN") begin(line.value.trim().toUpperCase());
    else if (name === "END") end(line.value.trim().toUpperCase());
    else if (current?.name === "VCALENDAR") {
      const value = plainText(line.value);
      if (value !== "" && !names.has(name)) names.set(name, value);
    } else {
      const same = current?.properties.get(name);
      if (same === undefined) current?.properties.set(name, [line]);
      else same.push(line);
    }
  }
  if (!isCalendar) throw new CalendarParseError("not-calendar");
  return { name: names.get("X-WR-CALNAME") ?? names.get("NAME") ?? null, events, zones };
}

/**
 * The value of a line that a component has once.
 * @param properties the lines of the component
 * @param name the name of the line
 * @returns the value of the first one, "" without one
 */
export function firstValueOf(properties: Properties, name: string): string {
  return properties.get(name)?.[0]?.value ?? "";
}
