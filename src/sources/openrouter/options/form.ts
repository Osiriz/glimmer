/**
 * The saved settings in the OpenRouter form: reading and showing them. Kept apart from options.ts so the settings module
 * can use it without an import cycle (options.ts saves the settings).
 */

import { openrouterBudgetInput } from "./elements";
import type { OpenrouterSettings } from "../settings";

/**
 * Read the settings from the form.
 * @returns the settings to save
 */
export function readOpenrouterSettings(): OpenrouterSettings {
  return { openrouterBudget: openrouterBudgetInput.value.trim() };
}

/**
 * Show saved settings in the form.
 * @param saved the saved settings
 */
export function showOpenrouterSettings(saved: OpenrouterSettings): void {
  openrouterBudgetInput.value = saved.openrouterBudget;
}
