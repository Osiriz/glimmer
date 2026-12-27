/** The form of the calendar on this page: the shared one, with the list that the server has. */

import { t } from "../../../../src/shared/i18n/translate";
import type { ListOutcome as ShownOutcome } from "../../../../src/sources/calendar/form/calendarStore";
import { calendarForm as sharedForm } from "../../../../src/sources/calendar/form/form";
import type { FormKit, SourceForm } from "../../ui/formKit";
import { addCalendar, type ListOutcome, removeCalendar } from "./listChange";

/**
 * Put the outcome of a change into words.
 * @param outcome the outcome
 * @returns the same with its text
 */
function inWords(outcome: ListOutcome): ShownOutcome {
  const { say, ...rest } = outcome;
  return { ...rest, text: say === null ? "" : t(say.key, say.params) };
}

/**
 * Build the form.
 * @param kit what it is built with
 * @returns the fields and their check
 */
export function calendarForm(kit: FormKit): SourceForm {
  const { ctx } = kit;
  const list = () => ctx.state().settings.calendarList;
  return sharedForm(kit, {
    list,
    add: async (channel, args) =>
      inWords(await addCalendar(ctx.api, channel, [...args, list().map(({ id }) => id)])),
    remove: async (id) => inWords(await removeCalendar(ctx.api, id)),
    changed: async (text, failed) => {
      // A form without other input is drawn again with the new list, and its status line with it.
      ctx.notify("calendar", text, failed);
      await ctx.refresh();
    },
  });
}
