/** What the calendar form remembers besides its controls. */

import type { CalendarEntry } from "../model";

export const calendarState: {
  /** The calendars; the host checked and stored each when it was added (saved). */
  list: CalendarEntry[];
} = { list: [] };
