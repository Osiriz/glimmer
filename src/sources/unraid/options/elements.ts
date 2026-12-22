/** The form of the source (options.html) and its preload bridge. */

import { mustGet } from "../../../renderer/dom";

export const unraidForm = mustGet("unraid-form", HTMLFormElement);
export const unraidUrlInput = mustGet("unraid-url", HTMLInputElement);
export const unraidKeyInput = mustGet("unraid-key", HTMLInputElement);
export const unraidLoadBtn = mustGet("unraid-load", HTMLButtonElement);
export const unraidClearKeyBtn = mustGet("unraid-clear-key", HTMLButtonElement);
export const unraidLoginHint = mustGet("unraid-login-hint", HTMLParagraphElement);
export const unraidStatus = mustGet("unraid-status", HTMLParagraphElement);
