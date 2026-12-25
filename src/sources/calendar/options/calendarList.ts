/**
 * The list of calendars in the form: one row per calendar with its kind and a button that removes it. Thin DOM code
 * (element creation and event delegation); what happens on removal is decided in options.ts. Kept free of the settings
 * module, so the settings can draw the saved list without an import cycle.
 */

import { t } from "../../../shared/i18n/translate";
import { calendarListEl, calendarLoadBtn } from "./elements";
import type { CalendarEntry } from "../model";

/**
 * One row of the list.
 * @param entry the calendar
 * @returns the row element
 */
function calendarRow(entry: CalendarEntry): HTMLLIElement {
  const row = document.createElement("li");
  row.className = "feed-item";
  const name = document.createElement("span");
  name.className = "feed-name";
  name.textContent = entry.name;
  const kind = document.createElement("span");
  kind.textContent = t(entry.kind === "url" ? "calendar.kindUrl" : "calendar.kindFile");
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "badge-remove";
  remove.dataset["id"] = entry.id;
  remove.setAttribute("aria-label", t("calendar.remove", { name: entry.name }));
  remove.textContent = "×";
  row.append(name, kind, remove);
  return row;
}

/**
 * Draw the list. Load needs at least one calendar.
 * @param list the calendars, in the order they were added
 */
export function showCalendarList(list: readonly CalendarEntry[]): void {
  calendarListEl.replaceChildren(...list.map(calendarRow));
  calendarLoadBtn.disabled = list.length === 0;
}

/**
 * The calendar a click on the list asks to remove.
 * @param event the click event on the list
 * @returns the id of the row whose remove button was clicked, null for any other click
 */
export function removedCalendar(event: Event): string | null {
  if (!(event.target instanceof Element)) return null;
  return event.target.closest<HTMLButtonElement>("button[data-id]")?.dataset["id"] ?? null;
}
