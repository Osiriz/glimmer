/**
 * The saved settings in the Steam form: reading and showing them. Kept apart from options.ts so the settings module
 * can use it without an import cycle (options.ts saves the settings).
 */

import { steamIdInput } from "./elements";
import type { SteamSettings } from "../settings";

/**
 * Read the settings from the form.
 * @returns the settings to save
 */
export function readSteamSettings(): SteamSettings {
  return { steamId: steamIdInput.value.trim() };
}

/**
 * Show saved settings in the form.
 * @param saved the saved settings
 */
export function showSteamSettings(saved: SteamSettings): void {
  steamIdInput.value = saved.steamId;
}
