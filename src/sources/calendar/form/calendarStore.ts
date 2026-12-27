/** The saved list of calendars, as the form sees it. A change is saved at once, not when the form is loaded. */

import type { CalendarEntry } from "../model";

/** What became of a change. */
export interface ListOutcome {
  readonly ok: boolean;
  /** The text to show, "" when there is nothing to say. */
  readonly text: string;
  /** How many events are ahead in an added calendar. */
  readonly upcoming?: number;
}

/** The list and how it is changed: in the settings of the app, or on the server. */
export interface CalendarStore {
  /** The calendars that are saved now. */
  readonly list: () => readonly CalendarEntry[];
  /** Hand an address, or the name and the text of a file, to the host, and list the calendar when it is usable. */
  readonly add: (
    channel: "calendar:add" | "calendar:import",
    args: readonly string[],
  ) => Promise<ListOutcome>;
  /** Take a calendar off the list and delete its stored address or file. */
  readonly remove: (id: string) => Promise<ListOutcome>;
  /** A change is over and its text is on the screen; the list is drawn again afterwards. */
  readonly changed: (text: string, failed: boolean) => Promise<void>;
}
