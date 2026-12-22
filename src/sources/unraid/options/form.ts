/**
 * The saved settings in the Unraid form: reading and showing them. Kept apart from options.ts so the settings module
 * can use it without an import cycle (options.ts saves the settings).
 */

import { unraidUrlInput } from "./elements";
import { updateUnraidLoginHint } from "./loginHint";
import type { UnraidSettings } from "../settings";

/**
 * Read the settings from the form.
 * @returns the settings to save
 */
export function readUnraidSettings(): UnraidSettings {
  return { unraidUrl: unraidUrlInput.value.trim() };
}

/**
 * Show saved settings in the form.
 * @param saved the saved settings
 */
export function showUnraidSettings(saved: UnraidSettings): void {
  unraidUrlInput.value = saved.unraidUrl;
  updateUnraidLoginHint();
}
