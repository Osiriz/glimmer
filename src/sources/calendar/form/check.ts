/** What the form of the calendar may save, and what it does with an address before the host gets it. */

import type { AppSettings } from "../../../shared/settings";
import { calendarRejectText } from "../addCalendar";
import { CALENDAR_MAX, normalizeCalendarUrl } from "../model";
import { formCheck, type FormCheck, pick, type Say } from "../../../sourcekit/form/check";

/**
 * Check the form. The list is not part of it: it is saved whenever it changes, and a form that was open for a while
 * must not bring back an older one.
 * @param draft the settings of the controls
 * @param listed how many calendars are in the saved list now
 * @returns the settings to save
 */
export function checkCalendar(draft: AppSettings, listed: number): FormCheck {
  return formCheck(
    { calendarList: listed === 0 ? "calendar.empty" : null },
    pick(draft, ["calendarTheme", "calendarUseAppColors", "calendarHue", "calendarHue2"]),
  );
}

/** An address that can go to the host, or the text that says why not. */
export type AddressCheck =
  { readonly ok: true; readonly url: string } | { readonly ok: false; readonly say: Say };

/**
 * Check what was typed: a usable address, with room left in the list.
 * @param text what the user typed
 * @param listed how many calendars are in the list
 * @returns the normalized address, or the text to show
 */
export function checkCalendarAddress(text: string, listed: number): AddressCheck {
  if (listed >= CALENDAR_MAX) return { ok: false, say: calendarRejectText("full") };
  const url = normalizeCalendarUrl(text);
  return url === null ? { ok: false, say: calendarRejectText("invalid-url") } : { ok: true, url };
}
