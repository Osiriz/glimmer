/** The form of the source (options.html) and its preload bridge. */

import { mustGet } from "../../../renderer/dom";

export const mediaplayerForm = mustGet("mediaplayer-form", HTMLFormElement);
export const mediaplayerLoadBtn = mustGet("mediaplayer-load", HTMLButtonElement);
export const mediaplayerStatus = mustGet("mediaplayer-status", HTMLParagraphElement);
export const mediaplayerPriorityCheckbox = mustGet("mediaplayer-priority", HTMLInputElement);
