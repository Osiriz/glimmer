/** Adds a calendar: checks an address or a file, stores it encrypted and answers with its entry for the list. */

import type { FetchLike } from "../../../core/http";
import { failureReport } from "../../../sourcekit/host/polling/failureReport";
import { upcomingEvents } from "../ics/calendar";
import type { ParsedCalendar } from "../ics/calendar";
import { plainText } from "../ics/lines";
import { CALENDAR_DAYS_AHEAD, CALENDAR_MAX, CALENDAR_NAME_MAX_LENGTH, normalizeCalendarUrl } from "../model";
import type { CalendarAdded, CalendarRejectReason } from "../model";
import { CalendarApiError, fetchCalendar, readCalendar } from "./api";
import type { CalendarErrorKind } from "./api";
import type { CalendarStore, StoredCalendar } from "./store";

/** What adding needs from its environment. */
export interface AddDeps {
  readonly fetchFn: FetchLike;
  readonly store: Pick<CalendarStore, "add" | "load">;
  /** Told why a check failed, for the log (never the address or the name of the file). */
  readonly onFailure: (report: string) => void;
  /** The current time in milliseconds. */
  readonly now: () => number;
  /** The IANA name of the host's time zone. */
  readonly zone: () => string;
}

/** Events counted for the answer at most. */
const COUNTED_EVENTS = 999;

/** What the user is told for each failure. */
const REASONS: Readonly<Record<CalendarErrorKind, CalendarRejectReason>> = {
  network: "unreachable",
  rate: "http-error",
  http: "http-error",
  "too-large": "too-large",
  shape: "not-calendar",
  missing: "not-calendar",
};

/**
 * Check a calendar and store it.
 * @param deps the network, the store and the log
 * @param listed the ids of the calendars in the list
 * @param stored what is stored for it
 * @param read fetches or reads it
 * @param fallbackName its name when it does not name itself
 * @returns the entry for the list, or why it was refused
 */
async function addCalendar(
  deps: AddDeps,
  listed: readonly string[],
  stored: StoredCalendar,
  read: () => Promise<ParsedCalendar>,
  fallbackName: string,
): Promise<CalendarAdded> {
  if (listed.length >= CALENDAR_MAX) return { ok: false, reason: "full" };
  for (const id of listed) {
    const other = await deps.store.load(id);
    if (other?.kind === stored.kind && other.content === stored.content)
      return { ok: false, reason: "duplicate" };
  }
  let calendar: ParsedCalendar;
  try {
    calendar = await read();
  } catch (error) {
    deps.onFailure(failureReport(error));
    // A bug in the reader: to the user, this is no calendar that can be read.
    return { ok: false, reason: error instanceof CalendarApiError ? REASONS[error.kind] : "not-calendar" };
  }
  const id = await deps.store.add(stored);
  if (id === null) return { ok: false, reason: "full" };
  const from = deps.now();
  const to = from + CALENDAR_DAYS_AHEAD * 86_400_000;
  const name = (calendar.name ?? fallbackName).slice(0, CALENDAR_NAME_MAX_LENGTH).trim();
  return {
    ok: true,
    entry: { id, kind: stored.kind, name: name === "" ? "Calendar" : name },
    upcoming: upcomingEvents(calendar, { from, to, zone: deps.zone(), limit: COUNTED_EVENTS }).length,
  };
}

/**
 * Add an address.
 * @param deps the network, the store and the log
 * @param text the address as typed
 * @param listed the ids of the calendars in the list
 * @returns the entry for the list, or why it was refused
 * @throws Error when it cannot be stored
 */
export async function addAddress(
  deps: AddDeps,
  text: string,
  listed: readonly string[],
): Promise<CalendarAdded> {
  const url = normalizeCalendarUrl(text);
  if (url === null) return { ok: false, reason: "invalid-url" };
  return addCalendar(
    deps,
    listed,
    { kind: "url", content: url },
    () => fetchCalendar(deps.fetchFn, url),
    // The host only: the path of an address can be its key.
    new URL(url).hostname.replace(/^www\./, ""),
  );
}

/**
 * Add a file.
 * @param deps the store and the log
 * @param fileName the name of the file
 * @param text its text
 * @param listed the ids of the calendars in the list
 * @returns the entry for the list, or why it was refused
 * @throws Error when it cannot be stored
 */
export function addFile(
  deps: AddDeps,
  fileName: string,
  text: string,
  listed: readonly string[],
): Promise<CalendarAdded> {
  return addCalendar(
    deps,
    listed,
    { kind: "file", content: text },
    async () => readCalendar(text),
    plainText(fileName).replace(/\.[A-Za-z]{1,5}$/, ""),
  );
}
