/** The calendar form in the app window. */

import { CardForm } from "../../../sourcekit/options/cardForm";
import { calendarForm } from "../form/form";
import { calendarSettings } from "../settings";
import { calendarSection } from "./elements";
import { ownCalendars } from "./ownCalendars";

export const calendarCardForm = new CardForm({
  section: calendarSection,
  settings: calendarSettings,
  build: (parts) => calendarForm(parts, ownCalendars(parts)),
});
