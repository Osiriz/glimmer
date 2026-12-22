/** The form of the source (options.html) and its preload bridge. */

import { mustGet } from "../../../renderer/dom";

export const piholeForm = mustGet("pihole-form", HTMLFormElement);
export const piholeUrlInput = mustGet("pihole-url", HTMLInputElement);
export const piholePasswordInput = mustGet("pihole-password", HTMLInputElement);
export const piholeLoadBtn = mustGet("pihole-load", HTMLButtonElement);
export const piholeClearPasswordBtn = mustGet("pihole-clear-password", HTMLButtonElement);
export const piholeLoginHint = mustGet("pihole-login-hint", HTMLParagraphElement);
export const piholeStatus = mustGet("pihole-status", HTMLParagraphElement);
