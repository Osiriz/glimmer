/** What the app does with the calendar form: the listed calendars and the look are sent to the main process, which has the rest. */

import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import { CALENDAR_COLORS } from "../settings";
import { calendar } from "./bridge";
import { calendarCardForm } from "./form";

export const calendarActions = cardFormActions({
  mode: "calendar",
  label: "Calendar",
  form: calendarCardForm,
  bridge: calendar,
  look: {
    colors: CALENDAR_COLORS,
    restyle: ({ primary, secondary }, { calendarTheme }) =>
      calendar.setStyle(primary, secondary, calendarTheme),
  },
  content: { keys: ["calendarList"], empty: "calendar.noneLeft" },
  start: ({ calendarList, calendarTheme }, { primary, secondary }) =>
    calendarList.length === 0 ? null : () => calendar.start(calendarList, primary, secondary, calendarTheme),
});
