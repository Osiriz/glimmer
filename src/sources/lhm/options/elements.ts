/** The form of the source (options.html) and its preload bridge. */

import { mustGet } from "../../../renderer/dom";

export const lhmForm = mustGet("lhm-form", HTMLFormElement);
export const lhmHostInput = mustGet("lhm-host", HTMLInputElement);
export const lhmPortInput = mustGet("lhm-port", HTMLInputElement);
export const lhmUserInput = mustGet("lhm-user", HTMLInputElement);
export const lhmPasswordInput = mustGet("lhm-password", HTMLInputElement);
export const lhmLoginHint = mustGet("lhm-login-hint", HTMLParagraphElement);
export const lhmThemeSelect = mustGet("lhm-theme", HTMLSelectElement);
export const lhmAppColorsCheckbox = mustGet("lhm-app-colors", HTMLInputElement);
export const lhmHistoryCheckbox = mustGet("lhm-history", HTMLInputElement);
export const lhmHueRange = mustGet("lhm-hue", HTMLInputElement);
export const lhmSwatch = mustGet("lhm-swatch", HTMLSpanElement);
export const lhmHue2Range = mustGet("lhm-hue2", HTMLInputElement);
export const lhmSwatch2 = mustGet("lhm-swatch2", HTMLSpanElement);
export const lhmCardsOrderZone = mustGet("lhm-cards-order", HTMLDivElement);
export const lhmCardsPool = mustGet("lhm-cards-pool", HTMLDivElement);
export const lhmLoadBtn = mustGet("lhm-load", HTMLButtonElement);
export const lhmClearLoginBtn = mustGet("lhm-clear-login", HTMLButtonElement);
export const lhmStatus = mustGet("lhm-status", HTMLParagraphElement);
