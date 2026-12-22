/** The form of the source (options.html) and its preload bridge. */

import { mustGet } from "../../../renderer/dom";

export const openrouterForm = mustGet("openrouter-form", HTMLFormElement);
export const openrouterKeyInput = mustGet("openrouter-key", HTMLInputElement);
export const openrouterBudgetInput = mustGet("openrouter-budget", HTMLInputElement);
export const openrouterLoadBtn = mustGet("openrouter-load", HTMLButtonElement);
export const openrouterClearKeyBtn = mustGet("openrouter-clear-key", HTMLButtonElement);
export const openrouterStatus = mustGet("openrouter-status", HTMLParagraphElement);
