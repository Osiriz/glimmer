/** The form of the source (options.html) and its preload bridge. */

import { mustGet } from "../../../renderer/dom";

export const adguardhomeForm = mustGet("adguardhome-form", HTMLFormElement);
export const adguardhomeUrlInput = mustGet("adguardhome-url", HTMLInputElement);
export const adguardhomeUserInput = mustGet("adguardhome-user", HTMLInputElement);
export const adguardhomePasswordInput = mustGet("adguardhome-password", HTMLInputElement);
export const adguardhomeLoadBtn = mustGet("adguardhome-load", HTMLButtonElement);
export const adguardhomeClearLoginBtn = mustGet("adguardhome-clear-login", HTMLButtonElement);
export const adguardhomeLoginHint = mustGet("adguardhome-login-hint", HTMLParagraphElement);
export const adguardhomeStatus = mustGet("adguardhome-status", HTMLParagraphElement);
