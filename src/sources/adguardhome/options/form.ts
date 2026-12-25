/**
 * The saved settings in the AdGuard Home form: reading and showing them. Kept apart from options.ts so the settings
 * module can use it without an import cycle (options.ts saves the settings).
 */

import { adguardhomeUrlInput } from "./elements";
import { updateAdguardhomeLoginHint } from "./loginHint";
import type { AdguardhomeSettings } from "../settings";

/**
 * Read the settings from the form.
 * @returns the settings to save
 */
export function readAdguardhomeSettings(): AdguardhomeSettings {
  return { adguardhomeUrl: adguardhomeUrlInput.value.trim() };
}

/**
 * Show saved settings in the form.
 * @param saved the saved settings
 */
export function showAdguardhomeSettings(saved: AdguardhomeSettings): void {
  adguardhomeUrlInput.value = saved.adguardhomeUrl;
  updateAdguardhomeLoginHint();
}
