/** What the reader of iCalendar files gives to the rest of the source. */

/** One date of an event (an event that repeats has many). */
export interface Occurrence {
  /** "" when the event has none. */
  readonly title: string;
  readonly location: string;
  /** Takes whole days, whatever the time zone. */
  readonly allDay: boolean;
  /** The beginning in milliseconds since the epoch; for whole days the local midnight of the first day. */
  readonly start: number;
  /** The end (exclusive) in milliseconds; for whole days the local midnight after the last one. Never before `start`. */
  readonly end: number;
}

/** Why a text could not be read: it is no calendar, or it has more events than any calendar should. */
export type CalendarParseErrorKind = "not-calendar" | "too-many-events";

/** A text that could not be read; its message never quotes the text. */
export class CalendarParseError extends Error {
  readonly kind: CalendarParseErrorKind;

  /** @param kind why */
  constructor(kind: CalendarParseErrorKind) {
    super(`Not a readable calendar (${kind}).`);
    this.name = "CalendarParseError";
    this.kind = kind;
  }
}
