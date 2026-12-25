/** What the app and the server need to know about the calendar source: its page, settings and when it is set up. */

import type { SourceDescriptor } from "../../sourcekit/sourceDescriptor";
import { CALENDAR_POLL_INTERVAL_MS } from "./intervals";
import { CalendarCardSchema } from "./model";

export const calendarSource = {
  templateDir: "calendar",
  cardSchema: CalendarCardSchema,
  settingKeys: ["calendarList", "calendarHue", "calendarHue2", "calendarTheme", "calendarUseAppColors"],
  refresh: { everyMs: CALENDAR_POLL_INTERVAL_MS, live: false },
  followsAppColors: true,
  // The addresses and files are kept per calendar (host/store.ts), not as the one secret of the source.
  secret: null,
  ready: (settings) => settings.calendarList.length > 0,
} as const satisfies SourceDescriptor;
