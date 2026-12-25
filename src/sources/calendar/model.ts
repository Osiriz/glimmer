/**
 * Calendar content source: the list of calendars in the settings, the input rules for an address, the answer to an
 * added calendar and the card the template renders (the next events of all calendars together).
 *
 * The address of a calendar often is its key (the "secret address" of Google Calendar opens the whole calendar), and an
 * imported file is personal data. So the settings hold only an id, the kind and a name; the address or the file is
 * stored encrypted by the host (`host/store.ts`) and never leaves it again.
 *
 * Everything here is free of Electron/DOM/network access.
 */

import * as z from "zod";
import { CardStyleSchema } from "../../shared/appearance/cardStyle";
import type { CardStyle } from "../../shared/appearance/cardStyle";
import { MessageCardSchema } from "../../sourcekit/messageCard";

/** The most calendars in the list. */
export const CALENDAR_MAX = 8;
/** Longest address of a calendar. */
export const CALENDAR_URL_MAX_LENGTH = 2048;
/** Longest name of a calendar in the list. */
export const CALENDAR_NAME_MAX_LENGTH = 80;
/** The largest file that can be imported, in bytes. */
export const CALENDAR_FILE_MAX_BYTES = 2 * 1024 * 1024;
/** Events in a card (a small display shows the first of them). */
export const CALENDAR_MAX_ENTRIES = 30;
/** How far ahead events are looked for, in days: a yearly event always has its next date in it. */
export const CALENDAR_DAYS_AHEAD = 366;
/** Longest title and location on the card. */
export const CALENDAR_TEXT_MAX_LENGTH = 200;
/** The default look: green and the app's distance of 129 steps from it, on dark surfaces. */
export const CALENDAR_DEFAULT_STYLE: CardStyle = { hue: 107, hue2: 236, theme: "dark" };

/** The id of a calendar: 32 hexadecimal digits. It is part of a file name, so nothing else may pass. */
export const CalendarIdSchema = z.string().regex(/^[0-9a-f]{32}$/);

/** One calendar of the list. */
export const CalendarEntrySchema = z.object({
  id: CalendarIdSchema,
  /** Asked again and again, or imported once. */
  kind: z.enum(["url", "file"]),
  /** The name the calendar gives itself, else the host of its address or the name of its file. */
  name: z.string().min(1).max(CALENDAR_NAME_MAX_LENGTH),
});
export type CalendarEntry = z.infer<typeof CalendarEntrySchema>;

/** The calendars in the order the user added them; one that is listed twice counts once. */
export const CalendarListSchema = z
  .array(CalendarEntrySchema)
  .max(CALENDAR_MAX)
  .transform((list) => list.filter((entry, index) => list.findIndex(({ id }) => id === entry.id) === index));

/**
 * The address of a calendar in its canonical form. `webcal://` is what calendar programs call an address to subscribe
 * to; it is asked over https.
 * @param text the address as typed
 * @returns the normalized address, or null when it is not an http(s) or webcal address without credentials or is too long
 */
export function normalizeCalendarUrl(text: string): string | null {
  const trimmed = text.trim().replace(/^webcals?:\/\//i, "https://");
  if (trimmed.length > CALENDAR_URL_MAX_LENGTH || /\s/.test(trimmed)) return null;
  const url = URL.parse(trimmed);
  if (url === null || (url.protocol !== "http:" && url.protocol !== "https:")) return null;
  if (url.username !== "" || url.password !== "") return null;
  // The fragment never reaches the server.
  url.hash = "";
  return url.href.length > CALENDAR_URL_MAX_LENGTH ? null : url.href;
}

/** Why a calendar was not added. A stable code; the form words it. */
export const CALENDAR_REJECT_REASONS = [
  "invalid-url",
  "unreachable",
  "http-error",
  "too-large",
  "not-calendar",
  "duplicate",
  "full",
] as const;
export type CalendarRejectReason = (typeof CALENDAR_REJECT_REASONS)[number];

/** The answer to an added or imported calendar: its entry for the list and how many events are ahead, or why not. */
export const CalendarAddedSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), entry: CalendarEntrySchema, upcoming: z.number().int().min(0) }),
  z.object({ ok: z.literal(false), reason: z.enum(CALENDAR_REJECT_REASONS) }),
]);
export type CalendarAdded = z.infer<typeof CalendarAddedSchema>;

/** A date without a time, `2026-12-25`. */
const DaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** A time of day on the 24-hour clock, `09:30`. */
const TimeSchema = z.string().regex(/^\d{2}:\d{2}$/);

/** One event on the card, in the time zone of the host. */
export const CalendarEventSchema = z.object({
  title: z.string().max(CALENDAR_TEXT_MAX_LENGTH),
  /** "" when the event has none. */
  location: z.string().max(CALENDAR_TEXT_MAX_LENGTH),
  /** The name of its calendar. */
  calendar: z.string().max(CALENDAR_NAME_MAX_LENGTH),
  /** The first day. */
  startDay: DaySchema,
  /** The last day it takes place on (the same as the first for most events). */
  endDay: DaySchema,
  /** Null for an event of whole days. */
  startTime: TimeSchema.nullable(),
  endTime: TimeSchema.nullable(),
  /** It has begun and is not over. */
  running: z.boolean(),
});
export type CalendarEvent = z.infer<typeof CalendarEventSchema>;

/** The next events of all calendars. */
export const CalendarAgendaSchema = z.object({
  kind: z.literal("agenda"),
  /** The day it is, so that the page needs no clock. */
  today: DaySchema,
  /** How many calendars are in the list (with one, its name on every event says nothing). */
  calendars: z.number().int().min(1).max(CALENDAR_MAX),
  events: z.array(CalendarEventSchema).min(1).max(CALENDAR_MAX_ENTRIES),
  /** An address failed its latest requests: its events may be out of date. */
  stale: z.boolean(),
});
export type CalendarAgenda = z.infer<typeof CalendarAgendaSchema>;

/** Everything the template needs: the colours and the content. */
export const CalendarCardSchema = z.object({
  style: CardStyleSchema,
  body: z.discriminatedUnion("kind", [CalendarAgendaSchema, MessageCardSchema]),
});
export type CalendarCard = z.infer<typeof CalendarCardSchema>;
export type CalendarBody = CalendarCard["body"];
