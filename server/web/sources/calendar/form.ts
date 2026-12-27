/** The form of the calendar with its list, which is saved whenever it changes. Thin DOM code: the rules are in `check.ts` and `listChange.ts`. */

import { t, tn } from "../../../../src/shared/i18n/translate";
import { calendarRejectText, readCalendarFile } from "../../../../src/sources/calendar/addCalendar";
import { CALENDAR_MAX } from "../../../../src/sources/calendar/model";
import { textInput } from "../../../../src/sourcekit/form/controls";
import { button, el } from "../../../../src/sourcekit/form/dom";
import { type FormKit, onEnter, type SourceForm, statusLine } from "../../ui/formKit";
import type { Say } from "../../view";
import { checkCalendar, checkCalendarAddress } from "./check";
import { addCalendar, type ListOutcome, removeCalendar } from "./listChange";

/**
 * The list of the calendars with the fields that add one.
 * @param kit what the form is built with
 * @returns the node
 */
function calendarList(kit: FormKit): HTMLElement {
  const { ctx } = kit;
  const saved = () => ctx.state().settings.calendarList;
  const status = statusLine();
  const list = el("ul", { class: "feed-list", attrs: { "aria-label": t("calendar.list") } });
  const input = kit.named(
    "calendarList",
    textInput(t("calendar.urlLabel"), {
      value: "",
      maxLength: 2048,
      placeholder: "https://example.org/calendar.ics",
      info: { label: "calendar.infoLabel", texts: ["calendar.info1", "calendar.info2", "calendar.info3"] },
      onInput: () => {
        input.setError(null);
        kit.touched();
      },
    }),
  );
  const file = el("input", { attrs: { type: "file", accept: ".ics,text/calendar", hidden: "" } });
  const say = ({ key, params }: Say): void => status.say(t(key, params));
  let busy = false;
  /**
   * Change the list, one change at a time.
   * @param change the change
   * @returns whether it was made
   */
  const run = async (change: () => Promise<ListOutcome>): Promise<boolean> => {
    if (busy) return false;
    busy = true;
    for (const each of [addButton, importButton, ...list.querySelectorAll("button")]) each.disabled = true;
    const outcome = await change();
    busy = false;
    for (const each of [addButton, importButton]) each.disabled = false;
    const { upcoming } = outcome;
    let text = outcome.say === null ? "" : t(outcome.say.key, outcome.say.params);
    if (outcome.say === null && upcoming !== undefined)
      text = upcoming === 0 ? t("calendar.addedEmpty") : tn("calendar.added", upcoming);
    status.say(text);
    // A form without other input is drawn again with the new list, and its status line with it.
    ctx.notify("calendar", text, !outcome.ok);
    await ctx.refresh();
    draw();
    return outcome.ok;
  };
  const draw = (): void => {
    list.replaceChildren(
      ...saved().map(({ id, kind, name }) =>
        el(
          "li",
          { class: "feed-item" },
          el("span", { class: "feed-name", text: name }),
          el("span", { text: t(kind === "url" ? "calendar.kindUrl" : "calendar.kindFile") }),
          button("×", () => void run(() => removeCalendar(ctx.api, id)), {
            class: "badge-remove",
            attrs: { "aria-label": t("calendar.remove", { name }) },
          }),
        ),
      ),
    );
  };
  const ids = (): string[] => saved().map(({ id }) => id);
  const add = async (): Promise<void> => {
    // Enter can arrive while a check is running.
    if (busy) return;
    const typed = input.input.value;
    const checked = checkCalendarAddress(typed, saved().length);
    if (!checked.ok) return say(checked.say);
    status.say(t("calendar.checking"));
    const added = await run(() => addCalendar(ctx.api, "calendar:add", [checked.url, ids()]));
    // Another address may have been typed during the check.
    if (added && input.input.value === typed) input.input.value = "";
  };
  const importFile = async (): Promise<void> => {
    const picked = file.files?.[0];
    if (picked === undefined) return;
    // The same file can be picked again (it was corrected, or the list was full).
    file.value = "";
    if (saved().length >= CALENDAR_MAX) return say(calendarRejectText("full"));
    const read = await readCalendarFile(picked);
    if (!read.ok) return say(read.say);
    status.say(t("calendar.checking"));
    await run(() => addCalendar(ctx.api, "calendar:import", [read.name, read.text, ids()]));
  };
  onEnter(input.input, () => void add());
  file.addEventListener("change", () => void importFile());
  const addButton = button(t("common.add"), () => void add(), { class: "btn-secondary btn-block" });
  // The file input is hidden: the button opens its dialog.
  const importButton = button(t("calendar.import"), () => file.click(), { class: "btn-secondary btn-block" });
  draw();
  return el(
    "div",
    { class: "form-row form-row--stack" },
    el("div", { class: "form-row" }, input.root, addButton, file, importButton),
    list,
    status.root,
  );
}

/**
 * Build the form.
 * @param kit what it is built with
 * @returns the fields and their check
 */
export function calendarForm(kit: FormKit): SourceForm {
  return {
    nodes: [
      calendarList(kit),
      kit.theme("calendarTheme"),
      ...kit.colors({
        follow: "calendarUseAppColors",
        primary: "calendarHue",
        secondary: "calendarHue2",
      }),
    ],
    check: () => checkCalendar(kit.draft, kit.ctx.state().settings.calendarList.length),
  };
}
