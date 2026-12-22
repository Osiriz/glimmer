/** The form of the source (options.html) and its preload bridge. */

import { mustGet } from "../../../renderer/dom";

export const clockForm = mustGet("clock-form", HTMLFormElement);
export const clockAppColorsCheckbox = mustGet("clock-app-colors", HTMLInputElement);
export const clockPrimaryRange = mustGet("clock-hue-primary", HTMLInputElement);
export const clockPrimarySwatch = mustGet("clock-swatch-primary", HTMLSpanElement);
export const clockSecondaryRange = mustGet("clock-hue-secondary", HTMLInputElement);
export const clockSecondarySwatch = mustGet("clock-swatch-secondary", HTMLSpanElement);
export const clockMinimalCheckbox = mustGet("clock-minimal", HTMLInputElement);
export const clockLoadBtn = mustGet("clock-load", HTMLButtonElement);
export const clockStatus = mustGet("clock-status", HTMLParagraphElement);
