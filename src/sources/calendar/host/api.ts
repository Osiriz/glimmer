/**
 * Client for calendars on the web (`GET <address>`, iCalendar) and the check that decides whether an address or a file is
 * a calendar.
 *
 * The network function is injected so the client is unit-tested without a network. The address often is the key of a
 * private calendar, so every failure is a CalendarApiError with a kind, an HTTP status and a cause code only.
 */

import { BodyTooLargeError, discardBody, networkCause, readBodyBytes } from "../../../core/http";
import type { FetchLike, FetchResponse } from "../../../core/http";
import { SourceApiError } from "../../../sourcekit/host/polling/sourceApiError";
import { decodeCalendarBytes, parseCalendar } from "../ics/calendar";
import type { ParsedCalendar } from "../ics/calendar";
import { CalendarParseError } from "../ics/types";

/**
 * Why a calendar could not be read.
 * - `rate`: HTTP 429
 * - `http`: another HTTP error status
 * - `network`: no (complete) answer: offline, unknown host, timeout
 * - `too-large`: more data or events than any calendar should have
 * - `shape`: an answer that is no calendar
 * - `missing`: the stored address or file is gone or cannot be decrypted
 */
export type CalendarErrorKind = "rate" | "http" | "network" | "too-large" | "shape" | "missing";

/** A calendar that could not be read; never contains the address. */
export class CalendarApiError extends SourceApiError<CalendarErrorKind> {
  /**
   * @param kind the failure category
   * @param status the HTTP status (0 when there was none)
   * @param causeCode why, as a code that is safe to log
   */
  constructor(kind: CalendarErrorKind, status: number, causeCode: string | null = null) {
    super("Calendar request", kind, status, causeCode);
    this.name = "CalendarApiError";
  }
}

const REQUEST_TIMEOUT_MS = 15_000;
/** The whole history of a busy calendar has a few MiB. */
const MAX_BODY_BYTES = 8 * 1024 * 1024;

/**
 * Read the text of a calendar.
 * @param text the text of a file or an answer
 * @param status the HTTP status of the answer, 0 for a file
 * @returns the calendar
 * @throws CalendarApiError "shape" for a text that is no calendar, "too-large" for one with too many events
 */
export function readCalendar(text: string, status = 0): ParsedCalendar {
  try {
    return parseCalendar(text);
  } catch (error) {
    // Anything else is a bug in the reader: it must not look like a bad calendar in the log.
    if (!(error instanceof CalendarParseError)) throw error;
    throw new CalendarApiError(error.kind === "not-calendar" ? "shape" : "too-large", status, error.kind);
  }
}

/**
 * Fetch and read a calendar.
 * @param fetchFn the network function
 * @param url the normalized address (never put into an error)
 * @param signal aborts the request (optional); a timeout is always added
 * @returns the calendar
 * @throws CalendarApiError when it could not be fetched or read
 */
export async function fetchCalendar(
  fetchFn: FetchLike,
  url: string,
  signal?: AbortSignal,
): Promise<ParsedCalendar> {
  let response: FetchResponse;
  try {
    response = await fetchFn(url, {
      // Calendars move (http to https, a file behind a download address); no credential header goes along.
      redirect: "follow",
      signal: AbortSignal.any([AbortSignal.timeout(REQUEST_TIMEOUT_MS), ...(signal ? [signal] : [])]),
      headers: { "User-Agent": "Glimmer", Accept: "text/calendar, */*;q=0.5" },
    });
  } catch (error) {
    throw new CalendarApiError("network", 0, networkCause(error));
  }
  const { status } = response;
  if (status < 200 || status >= 300) {
    await discardBody(response);
    throw new CalendarApiError(status === 429 ? "rate" : "http", status);
  }
  let bytes: Uint8Array;
  try {
    bytes = await readBodyBytes(response, MAX_BODY_BYTES);
  } catch (error) {
    // Reading can still time out, abort or drop (the signal covers it): a network failure.
    throw error instanceof BodyTooLargeError
      ? new CalendarApiError("too-large", status)
      : new CalendarApiError("network", status, networkCause(error));
  }
  return readCalendar(decodeCalendarBytes(bytes), status);
}
