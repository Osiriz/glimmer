/** The form of the source (options.html) and its preload bridge. */

import { mustGet } from "../../../renderer/dom";

export const steamForm = mustGet("steam-form", HTMLFormElement);
export const steamIdInput = mustGet("steam-id", HTMLInputElement);
export const steamKeyInput = mustGet("steam-key", HTMLInputElement);
export const steamLoadBtn = mustGet("steam-load", HTMLButtonElement);
export const steamClearKeyBtn = mustGet("steam-clear-key", HTMLButtonElement);
export const steamStatus = mustGet("steam-status", HTMLParagraphElement);
