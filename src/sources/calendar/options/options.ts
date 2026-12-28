/** What the app does with the calendar form: the listed calendars and the look are sent to the main process, which has the rest. */

import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import { CALENDAR_COLORS } from "../settings";
import { calendarStart, calendarStyle } from "../start";
import { calendar } from "./bridge";
import { calendarCardForm } from "./form";

export const calendarActions = cardFormActions({
  mode: "calendar",
  label: "Calendar",
  form: calendarCardForm,
  bridge: calendar,
  look: {
    colors: CALENDAR_COLORS,
    restyle: (colors, saved) => calendar.setStyle(...calendarStyle(saved, colors)),
  },
  content: { keys: ["calendarList"], empty: "calendar.empty" },
  start: (saved, colors) =>
    saved.calendarList.length === 0 ? null : () => calendar.start(...calendarStart(saved, colors)),
});
