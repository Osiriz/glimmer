/** What the calendar form asks of the main process. */

import { cardBridge, invokeSource, sendToSource } from "../../../sourcekit/options/cardBridge";
import type { IpcArgs } from "../../../shared/ipc";

export const calendar = {
  ...cardBridge("calendar"),
  // Check and store the address of a calendar; parse the answer with CalendarAddedSchema.
  add: (...args: IpcArgs<"calendar:add">) => invokeSource("calendar:add", ...args),
  // Check and store the text of a file; parse the answer with CalendarAddedSchema.
  import: (...args: IpcArgs<"calendar:import">) => invokeSource("calendar:import", ...args),
  // Delete the stored address or file of a calendar.
  remove: (id: string) => invokeSource("calendar:remove", id),
  // Open the template and start with the listed calendars.
  start: (...args: IpcArgs<"calendar:start">) => invokeSource("calendar:start", ...args),
  // Recolour the card (the two accent positions and the theme).
  setStyle: (...args: IpcArgs<"calendar:setStyle">) => sendToSource("calendar:setStyle", ...args),
};
