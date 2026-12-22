/**
 * Options of the exe that the server cannot offer, each with a reason code and the
 * value the server uses instead. The settings file never turns them on, the settings API refuses them, and the web
 * page does not show them. The source cards that follow the app colours then follow the app's own sliders.
 */

import type { AppSettings } from "../../../src/shared/settings";

/**
 * Why the server does not offer an option.
 * - `windowsAccentColor`: it follows the accent colour of Windows.
 * - `windowsMediaSessions`: it listens to the media sessions of Windows.
 */
export type UnavailableOptionReason = "windowsAccentColor" | "windowsMediaSessions";

/** The options the server does not offer: setting name, reason and the value used instead. */
export const UNAVAILABLE_OPTIONS = {
  appUseWindowColors: { reason: "windowsAccentColor", value: false },
  mediaplayerPriority: { reason: "windowsMediaSessions", value: false },
} as const satisfies Partial<
  Record<keyof AppSettings, { readonly reason: UnavailableOptionReason; readonly value: boolean }>
>;

/** The names of the settings the server does not offer. */
export type UnavailableOptionName = keyof typeof UNAVAILABLE_OPTIONS;

/** @returns the names of the settings the server does not offer */
export function unavailableOptionNames(): UnavailableOptionName[] {
  return Object.keys(UNAVAILABLE_OPTIONS) as UnavailableOptionName[];
}

/**
 * Put the fixed value of every unavailable option into the settings (a file edited by hand cannot turn one on).
 * @param settings the settings
 * @returns the settings with those values
 */
export function withUnavailableOptions(settings: AppSettings): AppSettings {
  const fixed: Record<string, boolean> = {};
  for (const name of unavailableOptionNames()) fixed[name] = UNAVAILABLE_OPTIONS[name].value;
  return { ...settings, ...fixed };
}
