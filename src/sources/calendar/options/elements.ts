/** The form of the source (options.html) and its preload bridge. */

import { mustGet } from "../../../renderer/dom";

export const calendarForm = mustGet("calendar-form", HTMLFormElement);
export const calendarUrlInput = mustGet("calendar-url", HTMLInputElement);
export const calendarAddBtn = mustGet("calendar-add", HTMLButtonElement);
export const calendarFileInput = mustGet("calendar-file", HTMLInputElement);
export const calendarImportBtn = mustGet("calendar-import", HTMLButtonElement);
export const calendarListEl = mustGet("calendar-list", HTMLUListElement);
export const calendarThemeSelect = mustGet("calendar-theme", HTMLSelectElement);
export const calendarAppColorsCheckbox = mustGet("calendar-app-colors", HTMLInputElement);
export const calendarHueRange = mustGet("calendar-hue", HTMLInputElement);
export const calendarSwatch = mustGet("calendar-swatch", HTMLSpanElement);
export const calendarHue2Range = mustGet("calendar-hue2", HTMLInputElement);
export const calendarSwatch2 = mustGet("calendar-swatch2", HTMLSpanElement);
export const calendarLoadBtn = mustGet("calendar-load", HTMLButtonElement);
export const calendarStatus = mustGet("calendar-status", HTMLParagraphElement);
