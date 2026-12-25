/**
 * What the forms of both variants share when a calendar is added: reading a picked file and the texts for a calendar
 * that was refused. Free of Electron/DOM access.
 */

import type { MessageKey } from "../../shared/i18n/messages";
import { decodeCalendarBytes } from "./ics/calendar";
import { CALENDAR_FILE_MAX_BYTES, CALENDAR_MAX } from "./model";
import type { CalendarRejectReason } from "./model";

/** Longest file name the host takes (`calendar:import`). */
const FILE_NAME_MAX_LENGTH = 260;

/** A text of the catalogue with its values. */
export interface CalendarText {
  readonly key: MessageKey;
  readonly params?: Readonly<Record<string, number>>;
}

const REJECT_KEYS: Readonly<Record<CalendarRejectReason, MessageKey>> = {
  "invalid-url": "calendar.invalidUrl",
  unreachable: "calendar.unreachable",
  "http-error": "calendar.httpError",
  "too-large": "calendar.tooLarge",
  "not-calendar": "calendar.notCalendar",
  duplicate: "calendar.alreadyListed",
  full: "calendar.listFull",
};

/**
 * The text for a calendar that was refused.
 * @param reason the reason of the host
 * @returns the text
 */
export function calendarRejectText(reason: CalendarRejectReason): CalendarText {
  const key = REJECT_KEYS[reason];
  return reason === "full" ? { key, params: { max: CALENDAR_MAX } } : { key };
}

/** The part of a picked `File` that is read. */
export type PickedFile = Pick<File, "name" | "size" | "arrayBuffer">;

/** A file that was read: what `calendar:import` gets, or the text that says why not. */
export type ReadFile =
  | { readonly ok: true; readonly name: string; readonly text: string }
  | { readonly ok: false; readonly say: CalendarText };

/**
 * Read a picked file. One that is too large is refused before it is read.
 * @param file the file
 * @returns its name and text, or the text to show
 */
export async function readCalendarFile(file: PickedFile): Promise<ReadFile> {
  if (file.size > CALENDAR_FILE_MAX_BYTES) return { ok: false, say: { key: "calendar.fileTooLarge" } };
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    // Moved or deleted since it was picked, or no permission.
    return { ok: false, say: { key: "calendar.fileUnreadable" } };
  }
  return {
    ok: true,
    name: file.name.slice(0, FILE_NAME_MAX_LENGTH),
    text: decodeCalendarBytes(bytes),
  };
}
