/** The IPC channels of the calendar source: the arguments the main process accepts. */

import * as z from "zod";
import { CardThemeSchema, HueSchema } from "../../shared/appearance/cardStyle";
import { cardChannels } from "../../sourcekit/ipcSchemas";
import {
  CALENDAR_FILE_MAX_BYTES,
  CALENDAR_MAX,
  CALENDAR_URL_MAX_LENGTH,
  CalendarIdSchema,
  CalendarListSchema,
} from "./model";

/** The calendars that are in the list already: they decide whether there is room and whether an address is new. */
const ListedSchema = z.array(CalendarIdSchema).max(CALENDAR_MAX);

export const calendarIpc = {
  ...cardChannels("calendar"),
  // An address to check and store (shape only; main normalizes it and asks the server).
  "calendar:add": z.tuple([z.string().max(CALENDAR_URL_MAX_LENGTH), ListedSchema]),
  // The name and the text of a file to check and store. A text never has more characters than its file has bytes.
  "calendar:import": z.tuple([z.string().max(260), z.string().max(CALENDAR_FILE_MAX_BYTES), ListedSchema]),
  // Delete the stored address or file of a calendar.
  "calendar:remove": z.tuple([CalendarIdSchema]),
  // The calendars to show, the two accent positions and the theme.
  "calendar:start": z.tuple([
    CalendarListSchema.refine((list) => list.length > 0),
    HueSchema,
    HueSchema,
    CardThemeSchema,
  ]),
  // Recolour the running card; needs no new request.
  "calendar:setStyle": z.tuple([HueSchema, HueSchema, CardThemeSchema]),
} as const;
