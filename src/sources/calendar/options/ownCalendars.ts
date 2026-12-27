/**
 * The list of calendars in the settings of the app. An address often is the key to the whole calendar, and a file is
 * personal data: both go to the main process, which checks them and stores them encrypted. The settings only hold the
 * id, kind and name of each calendar.
 */

import * as z from "zod";
import { t } from "../../../shared/i18n/translate";
import type { FormParts } from "../../../sourcekit/form/formParts";
import { calendarRejectText } from "../addCalendar";
import type { CalendarStore } from "../form/calendarStore";
import { CalendarAddedSchema } from "../model";

/**
 * The list the form of the app works on.
 * @param parts the settings of the form (a change is saved at once) and the way to the main process
 * @returns the list and how it is changed
 */
export function ownCalendars(parts: Pick<FormParts, "draft" | "ask" | "set">): CalendarStore {
  const list = () => parts.draft.calendarList;
  return {
    list,
    add: async (channel, args) => {
      const listed = list().map(({ id }) => id);
      const answer = await parts.ask(channel, [...args, listed], CalendarAddedSchema);
      if (!answer.ok) return { ok: false, text: answer.text };
      const added = answer.value;
      if (!added.ok) {
        const { key, params } = calendarRejectText(added.reason);
        return { ok: false, text: t(key, params) };
      }
      parts.set("calendarList", [...list(), added.entry]);
      return { ok: true, text: "", upcoming: added.upcoming };
    },
    remove: async (id) => {
      // Off the list first: a card on the display must not ask for a calendar that is gone.
      parts.set(
        "calendarList",
        list().filter((entry) => entry.id !== id),
      );
      const removed = await parts.ask("calendar:remove", [id], z.unknown());
      return removed.ok ? { ok: true, text: "" } : { ok: false, text: removed.text };
    },
    changed: () => Promise.resolve(),
  };
}
