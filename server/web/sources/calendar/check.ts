/** What the form of the calendar may send, and what it does with an address before the server gets it. */

import type { AppSettings } from "../../../../src/shared/settings";
import { calendarRejectText } from "../../../../src/sources/calendar/addCalendar";
import { CALENDAR_MAX, normalizeCalendarUrl } from "../../../../src/sources/calendar/model";
import { formCheck, type FormCheck, pick } from "../../../../src/sourcekit/form/check";
import type { Say } from "../../view";

/**
 * Check the form. The list is not sent with it: it is saved whenever it changes, and a form that was open for a while
 * must not bring back an older one.
 * @param draft the settings of the controls
 * @param listed how many calendars the server has now
 * @returns the settings to send
 */
export function checkCalendar(draft: AppSettings, listed: number): FormCheck {
  return formCheck(
    { calendarList: listed === 0 ? "calendar.empty" : null },
    pick(draft, ["calendarTheme", "calendarUseAppColors", "calendarHue", "calendarHue2"]),
  );
}

/** An address that can go to the server, or the text that says why not. */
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
