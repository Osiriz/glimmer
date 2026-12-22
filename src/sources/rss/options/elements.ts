/** The form of the source (options.html) and its preload bridge. */

import { mustGet } from "../../../renderer/dom";

export const rssForm = mustGet("rss-form", HTMLFormElement);
export const rssFeedInput = mustGet("rss-feed", HTMLInputElement);
export const rssAddBtn = mustGet("rss-add", HTMLButtonElement);
export const rssFeedList = mustGet("rss-feeds", HTMLUListElement);
export const rssThemeSelect = mustGet("rss-theme", HTMLSelectElement);
export const rssAppColorsCheckbox = mustGet("rss-app-colors", HTMLInputElement);
export const rssHueRange = mustGet("rss-hue", HTMLInputElement);
export const rssPageSecondsSelect = mustGet("rss-page-seconds", HTMLSelectElement);
export const rssSwatch = mustGet("rss-swatch", HTMLSpanElement);
export const rssHue2Range = mustGet("rss-hue2", HTMLInputElement);
export const rssSwatch2 = mustGet("rss-swatch2", HTMLSpanElement);
export const rssLoadBtn = mustGet("rss-load", HTMLButtonElement);
export const rssStatus = mustGet("rss-status", HTMLParagraphElement);
