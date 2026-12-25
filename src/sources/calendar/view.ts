/**
 * What the calendar card writes and how it divides the display. Without zod, because the card page bundles this file.
 * The days and times come ready in the time zone of the host, so nothing here needs a clock or a time zone.
 */

import type { CalendarAgenda, CalendarEvent } from "./model";

/** The names of the days and months, three letters each. */
const WEEKDAYS = "SunMonTueWedThuFriSat";
const MONTHS = "JanFebMarAprMayJunJulAugSepOctNovDec";
const DAY_MS = 86_400_000;
/** From this many days ahead on the weekday comes round again. */
const WEEK_DAYS = 7;
/** Shown for an event without a title. */
const NO_TITLE = "(No title)";

/**
 * One of the names.
 * @param names the names, three letters each
 * @param index its position from 0
 * @returns the name
 */
function nameAt(names: string, index: number): string {
  return names.slice(index * 3, index * 3 + 3);
}

/** The parts of a day as the card writes them. */
interface DayParts {
  readonly weekday: string;
  readonly day: number;
  readonly month: string;
}

/**
 * Split a day into the parts the card writes.
 * @param day the day, `2026-12-25`
 * @returns weekday, day of the month and month
 */
function dayParts(day: string): DayParts {
  const date = new Date(`${day}T00:00:00Z`);
  return {
    weekday: nameAt(WEEKDAYS, date.getUTCDay()),
    day: date.getUTCDate(),
    month: nameAt(MONTHS, date.getUTCMonth()),
  };
}

/**
 * The days from one day to another.
 * @param from the first day
 * @param to the other day
 * @returns whole days, negative when the other day is earlier
 */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/**
 * The date in the badge.
 * @param today the day it is
 * @returns for example "THU 25 DEC"
 */
export function badgeDate(today: string): string {
  const { weekday, day, month } = dayParts(today);
  return `${weekday} ${day} ${month}`.toUpperCase();
}

/**
 * Whether an event is under way in a way worth saying: one that takes the whole of today is just "today".
 * @param event the event
 * @returns true for a running event with times or of several days
 */
function isNow(event: CalendarEvent): boolean {
  return event.running && (event.startTime !== null || event.startDay !== event.endDay);
}

/**
 * The day of the first event.
 * @param event the event
 * @param today the day it is
 * @returns "NOW", "TODAY", "TOMORROW" or for example "MON · 28 DEC"
 */
function dayLabel(event: CalendarEvent, today: string): string {
  if (isNow(event)) return "NOW";
  const ahead = daysBetween(today, event.startDay);
  if (ahead === 0) return "TODAY";
  if (ahead === 1) return "TOMORROW";
  const { weekday, day, month } = dayParts(event.startDay);
  return `${weekday} · ${day} ${month}`.toUpperCase();
}

/**
 * The last day of an event of several days.
 * @param event the event
 * @param today the day it is
 * @returns for example "until 3 Jan"
 */
function untilDay(event: CalendarEvent, today: string): string {
  if (event.endDay === today) return "until today";
  const { day, month } = dayParts(event.endDay);
  return `until ${day} ${month}`;
}

/**
 * When an event takes place, as far as its day does not say it.
 * @param event the event
 * @param today the day it is
 * @param long whether there is room for the end of an event that has not begun
 * @returns for example "All day", "09:30", "09:30 – 10:15", "until 17:00" or "until 3 Jan"
 */
export function whenText(event: CalendarEvent, today: string, long: boolean): string {
  const { startTime, endTime } = event;
  const severalDays = event.startDay !== event.endDay;
  if (startTime === null) return severalDays ? untilDay(event, today) : "All day";
  if (event.running) {
    return endTime !== null && event.endDay === today ? `until ${endTime}` : untilDay(event, today);
  }
  if (!long || endTime === null || (endTime === startTime && !severalDays)) return startTime;
  // An event over midnight is understood by its times; one that takes a whole day or longer needs its last day.
  return severalDays && (daysBetween(event.startDay, event.endDay) > 1 || endTime >= startTime)
    ? `${startTime}, ${untilDay(event, today)}`
    : `${startTime} – ${endTime}`;
}

/** What the page writes for an event. */
interface EventView {
  readonly title: string;
  readonly when: string;
  /** Calendar and location, "" without either. */
  readonly meta: string;
  /** Under way, today or tomorrow: drawn with the accent. */
  readonly near: boolean;
}

/** The large panel. */
export interface HeroView extends EventView {
  readonly label: string;
}

/** One of the other events. */
export interface RowView extends EventView {
  /** "NOW", the weekday of the coming days, or the month: "TUE 23" says nothing about a day in three months. */
  readonly above: string;
  /** The day of the month. */
  readonly day: string;
}

/** Everything the page writes for an agenda. */
export interface AgendaView {
  readonly date: string;
  readonly hero: HeroView;
  readonly rows: readonly RowView[];
}

/**
 * What the page writes for an agenda.
 * @param agenda the events (at least one, the next one first)
 * @returns the texts, null for an agenda without an event
 */
export function agendaView(agenda: CalendarAgenda): AgendaView | null {
  const { today, calendars } = agenda;
  const [first, ...others] = agenda.events;
  if (first === undefined) return null;
  const common = (event: CalendarEvent, long: boolean): EventView => ({
    title: event.title.trim() === "" ? NO_TITLE : event.title,
    when: whenText(event, today, long),
    // With one calendar, its name on every event says nothing.
    meta: [calendars > 1 ? event.calendar : "", event.location].filter((text) => text !== "").join(" · "),
    near: event.running || daysBetween(today, event.startDay) <= 1,
  });
  return {
    date: badgeDate(today),
    hero: { ...common(first, true), label: dayLabel(first, today) },
    rows: others.map((event) => {
      const now = isNow(event);
      const shown = now ? today : event.startDay;
      const { weekday, day, month } = dayParts(shown);
      const above = now ? "Now" : daysBetween(today, shown) < WEEK_DAYS ? weekday : month;
      return { ...common(event, false), above: above.toUpperCase(), day: String(day) };
    }),
  };
}

/** Lowest row at the normal text size, in layout pixels: two lines of text with their padding. */
export const ROW_HEIGHT = 45;
/** Narrowest column at the normal text size. */
const MIN_COLUMN_WIDTH = 236;
/** A column wider than this is split while there are events for it. */
const MAX_COLUMN_WIDTH = 620;
/** The text sizes of the rows, largest first. */
const ROW_SCALES = [2, 1.8, 1.6, 1.4, 1.2, 1.1, 1] as const;
/** How much higher than its text a row gets below the large panel, and on a long display with few events. */
const ROW_GROWTH = 1.25;
const MAX_ROW_GROWTH = 1.9;
/** The share of the room the list grows to with that, so that the large panel is not mostly empty. */
const LIST_SHARE = 0.6;

/** How the list of the other events is divided. */
export interface ListLayout {
  readonly columns: number;
  readonly rows: number;
  /** Events that are shown; the others have no room. */
  readonly shown: number;
  /** Columns the first one covers, so that an incomplete grid has no hole. */
  readonly span: number;
  /** The size of the texts. */
  readonly scale: number;
}

/**
 * Divide the list: the largest text with which every event fits; when not even the normal size holds them all, as many
 * whole rows as there is room for.
 * @param width the width of the list in layout pixels
 * @param height its height
 * @param gap the space between two rows or columns
 * @param count the number of events in it (at least one)
 * @returns the division
 */
export function listLayout(width: number, height: number, gap: number, count: number): ListLayout {
  let division = { columns: 1, most: 1, scale: 1 };
  for (const scale of ROW_SCALES) {
    const most = Math.max(1, Math.floor((height + gap) / (ROW_HEIGHT * scale + gap)));
    const widest = Math.max(1, Math.floor((width + gap) / (MIN_COLUMN_WIDTH * scale + gap)));
    const wanted = Math.max(Math.ceil(count / most), Math.ceil(width / MAX_COLUMN_WIDTH));
    division = { columns: Math.min(wanted, widest, count), most, scale };
    // A narrow or low list keeps to smaller text: a line has to hold a few words, and a row its two lines.
    const roomy = width >= MIN_COLUMN_WIDTH * scale && height >= ROW_HEIGHT * scale;
    if (roomy && division.columns * most >= count) break;
  }
  const { columns, most, scale } = division;
  const shown = Math.min(count, columns * most);
  const rows = Math.ceil(shown / columns);
  return { columns, rows, shown, span: Math.min(columns, 1 + rows * columns - shown), scale };
}

/**
 * The height of the list below the large panel: what its rows need and a little more; the panel takes the rest. With few
 * events on a long display both grow.
 * @param layout the division for the most room the list can have
 * @param height the room for the panel and the list
 * @param most that room
 * @param gap the space between two rows
 * @returns the height in layout pixels
 */
export function listHeight(layout: ListLayout, height: number, most: number, gap: number): number {
  const rows = layout.rows * ROW_HEIGHT * layout.scale;
  const gaps = (layout.rows - 1) * gap;
  const wanted = Math.min(
    Math.max(rows * ROW_GROWTH + gaps, height * LIST_SHARE),
    rows * MAX_ROW_GROWTH + gaps,
  );
  return Math.round(Math.min(most, wanted));
}
