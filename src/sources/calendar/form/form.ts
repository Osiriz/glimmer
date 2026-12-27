/**
 * The form of the calendar with its list, for the app window and the page of the server. The list is saved whenever it
 * changes; how, differs between the two and comes in as {@link CalendarStore}. Thin DOM code: the rules are in `check.ts`.
 */

import { t, tn } from "../../../shared/i18n/translate";
import { onEnter, statusLine, textInput } from "../../../sourcekit/form/controls";
import type { Say } from "../../../sourcekit/form/check";
import { button, el } from "../../../sourcekit/form/dom";
import type { FormParts, SourceForm } from "../../../sourcekit/form/formParts";
import { calendarRejectText, readCalendarFile } from "../addCalendar";
import { CALENDAR_MAX, CALENDAR_URL_MAX_LENGTH } from "../model";
import { CALENDAR_COLORS } from "../settings";
import type { CalendarStore, ListOutcome } from "./calendarStore";
import { checkCalendar, checkCalendarAddress } from "./check";

/**
 * The list of the calendars with the fields that add one.
 * @param parts what the form is built with
 * @param store the saved list
 * @returns the node
 */
function calendarList(parts: FormParts, store: CalendarStore): HTMLElement {
  const status = statusLine();
  const list = el("ul", { class: "feed-list", attrs: { "aria-label": t("calendar.list") } });
  const input = parts.named(
    "calendarList",
    textInput(t("calendar.urlLabel"), {
      value: "",
      maxLength: CALENDAR_URL_MAX_LENGTH,
      placeholder: "https://example.org/calendar.ics",
      info: { label: "calendar.infoLabel", texts: ["calendar.info1", "calendar.info2", "calendar.info3"] },
      onInput: () => {
        input.setError(null);
        parts.touched();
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
    let text = outcome.text;
    if (text === "" && upcoming !== undefined)
      text = upcoming === 0 ? t("calendar.addedEmpty") : tn("calendar.added", upcoming);
    status.say(text);
    await store.changed(text, !outcome.ok);
    draw();
    return outcome.ok;
  };
  const draw = (): void => {
    list.replaceChildren(
      ...store.list().map(({ id, kind, name }) =>
        el(
          "li",
          { class: "feed-item" },
          el("span", { class: "feed-name", text: name }),
          el("span", { text: t(kind === "url" ? "calendar.kindUrl" : "calendar.kindFile") }),
          button("×", () => void run(() => store.remove(id)), {
            class: "badge-remove",
            attrs: { "aria-label": t("calendar.remove", { name }) },
          }),
        ),
      ),
    );
  };
  const add = async (): Promise<void> => {
    // Enter can arrive while a check is running.
    if (busy) return;
    const typed = input.input.value;
    const checked = checkCalendarAddress(typed, store.list().length);
    if (!checked.ok) return say(checked.say);
    status.say(t("calendar.checking"));
    const added = await run(() => store.add("calendar:add", [checked.url]));
    if (!added) return;
    input.setError(null);
    // Another address may have been typed during the check.
    if (input.input.value === typed) input.input.value = "";
  };
  const importFile = async (): Promise<void> => {
    const picked = file.files?.[0];
    if (picked === undefined) return;
    // The same file can be picked again (it was corrected, or the list was full).
    file.value = "";
    if (store.list().length >= CALENDAR_MAX) return say(calendarRejectText("full"));
    const read = await readCalendarFile(picked);
    if (!read.ok) return say(read.say);
    status.say(t("calendar.checking"));
    if (await run(() => store.add("calendar:import", [read.name, read.text]))) input.setError(null);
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
 * @param parts what it is built with
 * @param store the saved list
 * @returns the fields and their check
 */
export function calendarForm(parts: FormParts, store: CalendarStore): SourceForm {
  return {
    nodes: [calendarList(parts, store), parts.theme("calendarTheme"), ...parts.colors(CALENDAR_COLORS)],
    check: () => checkCalendar(parts.draft, store.list().length),
  };
}
