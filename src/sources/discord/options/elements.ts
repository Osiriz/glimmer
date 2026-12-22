/** The form of the source (options.html) and its preload bridge. */

import { mustGet } from "../../../renderer/dom";

export const discordForm = mustGet("discord-form", HTMLFormElement);
export const discordTokenInput = mustGet("discord-token", HTMLInputElement);
export const discordGuildSelect = mustGet("discord-guild", HTMLSelectElement);
export const discordChannelSelect = mustGet("discord-channel", HTMLSelectElement);
export const discordReloadBtn = mustGet("discord-reload", HTMLButtonElement);
export const discordLoadBtn = mustGet("discord-load", HTMLButtonElement);
export const discordClearTokenBtn = mustGet("discord-clear-token", HTMLButtonElement);
export const discordStatus = mustGet("discord-status", HTMLParagraphElement);
