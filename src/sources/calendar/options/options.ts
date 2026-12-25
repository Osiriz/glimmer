/**
 * Calendar content mode (renderer side): the list of calendars, the colour controls, starting and stopping the
 * template view, and capturing its frames for the display.
 *
 * An address often is the key to the whole calendar, and a file is personal data: both go to the main process, which
 * checks them and stores them encrypted, and are not kept here. The settings (localStorage) only hold the id, kind and
 * name of each calendar, saved as soon as a calendar was stored. Nothing typed or picked is ever logged.
 */

import { t, tn } from "../../../shared/i18n/translate";
import { onAppStyleChange, readAppStyle } from "../../../renderer/appThemeForm";
import { logger } from "../../../renderer/elements";
import { ipcErrorMessage } from "../../../renderer/ipcErrors";
import { saveSettings } from "../../../renderer/settings";
import { state } from "../../../renderer/state";
import {
  removeStoredSecret,
  startTemplateCard,
  wireCardSignals,
} from "../../../sourcekit/options/templateCard";
import { calendarRejectText, readCalendarFile } from "../addCalendar";
import type { CalendarText } from "../addCalendar";
import { CALENDAR_MAX, CalendarAddedSchema, normalizeCalendarUrl } from "../model";
import { calendar } from "./bridge";
import { removedCalendar, showCalendarList } from "./calendarList";
import {
  calendarAddBtn,
  calendarAppColorsCheckbox,
  calendarFileInput,
  calendarForm,
  calendarHue2Range,
  calendarHueRange,
  calendarImportBtn,
  calendarListEl,
  calendarLoadBtn,
  calendarStatus,
  calendarThemeSelect,
  calendarUrlInput,
} from "./elements";
import { readCalendarFollowsApp, readCalendarStyle, syncCalendarColors, updateCalendarSwatch } from "./form";
import { calendarState } from "./state";

/**
 * Show a line below the form.
 * @param text the status text ("" clears it)
 */
function setStatus(text: string): void {
  calendarStatus.textContent = text;
}

/**
 * Show a text of the catalogue below the form.
 * @param text the key and the values
 */
function say(text: CalendarText): void {
  setStatus(t(text.key, text.params));
}

/** Open the template view and start the card. The first card arrives later; its "painted" signal triggers the capture. */
export async function loadCalendar(): Promise<void> {
  await startTemplateCard({
    mode: "calendar",
    label: "Calendar",
    bridge: calendar,
    loadButton: calendarLoadBtn,
    setStatus,
    start: () => {
      const style = readCalendarStyle();
      return calendar.start(calendarState.list, style.hue, style.hue2, style.theme);
    },
    keepLoadButtonDisabled: () => calendarState.list.length === 0,
  });
}

/** Start the card from the saved calendars, if there are any (when the mode is selected and after the display connected). */
export async function autoLoadCalendar(): Promise<void> {
  if (calendarState.list.length > 0) await loadCalendar();
}

/** Apply a changed list: save it; a card on the display restarts with it, the last calendar removed ends it. */
async function applyListChange(): Promise<void> {
  showCalendarList(calendarState.list);
  saveSettings();
  if (state.screenMode !== "calendar" || !state.websiteLoaded) return;
  if (calendarState.list.length === 0) {
    await removeStoredSecret({
      clear: () => Promise.resolve(calendar.stop()),
      setStatus,
      message: t("calendar.noneLeft"),
      refresh: () => Promise.resolve(),
    });
  } else {
    await loadCalendar();
  }
}

/**
 * Hand a calendar to the main process and list it when it is usable. Both buttons are locked meanwhile.
 * @param ask asks the main process, with the ids of the listed calendars
 * @returns whether the calendar was added
 */
async function addCalendar(ask: (listed: string[]) => Promise<unknown>): Promise<boolean> {
  calendarAddBtn.disabled = true;
  calendarImportBtn.disabled = true;
  setStatus(t("calendar.checking"));
  try {
    const added = CalendarAddedSchema.parse(await ask(calendarState.list.map(({ id }) => id)));
    if (!added.ok) {
      say(calendarRejectText(added.reason));
      return false;
    }
    calendarState.list = [...calendarState.list, added.entry];
    const done = added.upcoming === 0 ? t("calendar.addedEmpty") : tn("calendar.added", added.upcoming);
    setStatus(done);
    await applyListChange();
    // The start of a running card clears the line; a reason why it failed stays.
    if (calendarStatus.textContent === "") setStatus(done);
    return true;
  } catch (error) {
    setStatus(ipcErrorMessage(error));
    logger.warn(`Calendar could not be added: ${ipcErrorMessage(error)}`);
    return false;
  } finally {
    calendarAddBtn.disabled = false;
    calendarImportBtn.disabled = false;
  }
}

/**
 * Whether another calendar may be added; a full list says so.
 * @returns true when there is room
 */
function hasRoom(): boolean {
  if (calendarState.list.length < CALENDAR_MAX) return true;
  say(calendarRejectText("full"));
  return false;
}

/** Check the typed address and add it to the list when it is a usable calendar. */
async function addTypedAddress(): Promise<void> {
  // Enter can arrive while a check is running.
  if (calendarAddBtn.disabled || !hasRoom()) return;
  const url = normalizeCalendarUrl(calendarUrlInput.value);
  if (url === null) {
    say(calendarRejectText("invalid-url"));
    calendarUrlInput.focus();
    return;
  }
  if (await addCalendar((listed) => calendar.add(url, listed))) calendarUrlInput.value = "";
}

/** Import the picked file. */
async function importPickedFile(): Promise<void> {
  const file = calendarFileInput.files?.[0];
  if (file === undefined) return;
  // The same file can be picked again (it was corrected, or the list was full).
  calendarFileInput.value = "";
  if (!hasRoom()) return;
  const read = await readCalendarFile(file);
  if (read.ok) await addCalendar((listed) => calendar.import(read.name, read.text, listed));
  else say(read.say);
}

/**
 * Take a calendar off the list and delete its stored address or file.
 * @param id the calendar
 */
async function removeCalendar(id: string): Promise<void> {
  calendarState.list = calendarState.list.filter((entry) => entry.id !== id);
  setStatus("");
  await applyListChange();
  try {
    await calendar.remove(id);
  } catch (error) {
    setStatus(ipcErrorMessage(error));
    logger.warn(`The stored calendar could not be deleted: ${ipcErrorMessage(error)}`);
  }
}

/** Send the picked colours to the card (no new request). */
function sendStyle(): void {
  const style = readCalendarStyle();
  calendar.setStyle(style.hue, style.hue2, style.theme);
}

/** Send the picked colours to the card (no new request) and save them. */
function applyStyle(): void {
  sendStyle();
  saveSettings();
}

/** Wire the form, the colour controls and the "card painted" signal of the template view. */
export function wireCalendarControls(): void {
  calendarForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void autoLoadCalendar();
  });
  calendarAddBtn.addEventListener("click", () => void addTypedAddress());
  // Enter adds the typed address (it must not load the card).
  calendarUrlInput.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    void addTypedAddress();
  });
  // The file input is hidden: the button opens its dialog.
  calendarImportBtn.addEventListener("click", () => calendarFileInput.click());
  calendarFileInput.addEventListener("change", () => void importPickedFile());
  calendarListEl.addEventListener("click", (event) => {
    const id = removedCalendar(event);
    if (id !== null) void removeCalendar(id);
  });
  // Dragging only previews the colour; the card is recoloured on release (every repaint
  // of the whole screen costs about two seconds on the serial link).
  for (const range of [calendarHueRange, calendarHue2Range]) {
    range.addEventListener("input", updateCalendarSwatch);
    range.addEventListener("change", applyStyle);
  }
  calendarThemeSelect.addEventListener("change", () => {
    updateCalendarSwatch();
    applyStyle();
  });
  // The box shows the colours of the app (locked) or brings the picked ones back; the card follows.
  calendarAppColorsCheckbox.addEventListener("change", () => {
    syncCalendarColors(readAppStyle());
    applyStyle();
  });
  // The colours of the app changed (a slider, Windows, the default colours): follow them while the box is ticked.
  // A step of the colour cycle only recolours the card, nothing is saved at its pace (D73).
  onAppStyleChange((appStyle, cycleStep) => {
    if (!readCalendarFollowsApp()) return;
    syncCalendarColors(appStyle);
    if (cycleStep) sendStyle();
    else applyStyle();
  });
  wireCardSignals("calendar", calendar);
}
