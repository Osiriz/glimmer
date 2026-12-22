/** The form of the source (options.html) and its preload bridge. */

import { mustGet } from "../../../renderer/dom";

export const weatherForm = mustGet("weather-form", HTMLFormElement);
export const weatherSearchInput = mustGet("weather-search", HTMLInputElement);
export const weatherSearchBtn = mustGet("weather-search-btn", HTMLButtonElement);
export const weatherPlaceSelect = mustGet("weather-place", HTMLSelectElement);
export const weatherLoadBtn = mustGet("weather-load", HTMLButtonElement);
export const weatherStatus = mustGet("weather-status", HTMLParagraphElement);
