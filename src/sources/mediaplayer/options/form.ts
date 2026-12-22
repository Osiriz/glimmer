/**
 * The saved settings in the Media Player form: reading and showing them. Kept apart from options.ts so the settings module
 * can use it without an import cycle (options.ts saves the settings).
 */

import type { MediaplayerSettings } from "../settings";
import { mediaplayerState } from "./state";

/**
 * Read the settings from the form.
 * @returns the settings to save
 */
export function readMediaplayerSettings(): MediaplayerSettings {
  return { mediaplayerPriority: mediaplayerState.priority };
}

/**
 * Show saved settings in the form.
 * @param saved the saved settings
 */
export function showMediaplayerSettings(saved: MediaplayerSettings): void {
  mediaplayerState.priority = saved.mediaplayerPriority;
}
