/**
 * How the page changes the list of calendars. The list is saved at once and not with the button of the form: the address
 * or file of a new calendar is already stored on the server then, and must not stay there without its entry. Tested
 * without a browser: the calls come in as an argument.
 */

import { CalendarAddedSchema } from "../../../../src/sources/calendar/model";
import type { CalendarEntry } from "../../../../src/sources/calendar/model";
import { calendarRejectText } from "../../../../src/sources/calendar/addCalendar";
import type { Api, Result, SaveOutcome } from "../../api";
import { problemText, savedText, type Say } from "../../view";

/** The calls the list needs. */
export type ListApi = Pick<Api, "call" | "saveSettings" | "state">;

/** What became of a change: the text to show (null: nothing to say) and whether it failed. */
export interface ListOutcome {
  readonly ok: boolean;
  readonly say: Say | null;
  /** How many events are ahead in an added calendar. */
  readonly upcoming?: number;
}

/**
 * Save a changed list. It starts from what the server has now, because another window may have changed it.
 * @param api the calls
 * @param change makes the new list
 * @returns the answer of the save
 */
async function saveList(
  api: ListApi,
  change: (list: readonly CalendarEntry[]) => CalendarEntry[],
): Promise<Result<SaveOutcome>> {
  const now = await api.state();
  if (!now.ok) return now;
  return api.saveSettings({ calendarList: change(now.value.settings.calendarList) });
}

/**
 * What to say when the list was saved but the card on the display could not start with it.
 * @param saved the answer of the save
 * @returns the text, null when nothing failed
 */
function notStarted(saved: SaveOutcome): Say | null {
  return saved.startError === null ? null : savedText(saved.shown, saved.startError, "");
}

/**
 * Hand a calendar to the server and list it.
 * @param api the calls
 * @param channel an address or a file
 * @param args the arguments of the channel
 * @returns what to say
 */
export async function addCalendar(
  api: ListApi,
  channel: "calendar:add" | "calendar:import",
  args: readonly unknown[],
): Promise<ListOutcome> {
  const answer = await api.call(channel, args);
  if (!answer.ok) return { ok: false, say: problemText(answer.problem) };
  const added = CalendarAddedSchema.safeParse(answer.value);
  if (!added.success) return { ok: false, say: { key: "web.error.refused" } };
  if (!added.data.ok) return { ok: false, say: calendarRejectText(added.data.reason) };
  const { entry, upcoming } = added.data;
  const saved = await saveList(api, (list) => [...list, entry]);
  if (saved.ok) return { ok: true, say: notStarted(saved.value), upcoming };
  // The list may be saved although the answer was lost. What is in no list is deleted; when the server does not even
  // say that, it does so itself later.
  const now = await api.state();
  if (now.ok) {
    if (now.value.settings.calendarList.some(({ id }) => id === entry.id)) {
      return { ok: true, say: null, upcoming };
    }
    await api.call("calendar:remove", [entry.id]);
  }
  return { ok: false, say: problemText(saved.problem) };
}

/**
 * Take a calendar off the list, then delete its stored address or file.
 * @param api the calls
 * @param id the calendar
 * @returns what to say
 */
export async function removeCalendar(api: ListApi, id: string): Promise<ListOutcome> {
  let left = 0;
  const saved = await saveList(api, (list) => {
    const kept = list.filter((entry) => entry.id !== id);
    left = kept.length;
    return kept;
  });
  if (!saved.ok) return { ok: false, say: problemText(saved.problem) };
  const removed = await api.call("calendar:remove", [id]);
  if (!removed.ok) return { ok: false, say: problemText(removed.problem) };
  // The card cannot start without a calendar: that is no failure to report.
  return { ok: true, say: left === 0 ? { key: "calendar.noneLeft" } : notStarted(saved.value) };
}
