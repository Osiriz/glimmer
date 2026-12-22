/**
 * The saved settings in the Pi-hole form: reading and showing them. Kept apart from options.ts so the settings module
 * can use it without an import cycle (options.ts saves the settings).
 */

import { piholeUrlInput } from "./elements";
import { updatePiholeLoginHint } from "./loginHint";
import type { PiholeSettings } from "../settings";

/**
 * Read the settings from the form.
 * @returns the settings to save
 */
export function readPiholeSettings(): PiholeSettings {
  return { piholeUrl: piholeUrlInput.value.trim() };
}

/**
 * Show saved settings in the form.
 * @param saved the saved settings
 */
export function showPiholeSettings(saved: PiholeSettings): void {
  piholeUrlInput.value = saved.piholeUrl;
  updatePiholeLoginHint();
}
