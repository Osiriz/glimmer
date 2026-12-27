/** The colours of a card that can follow those of the app. No DOM, so that it is tested without a browser. */

import type { AppStyle } from "../../shared/appearance/appTheme";
import type { AppSettings } from "../../shared/settings";

/** The settings with a value of a type. */
export type KeyOf<V> = { [K in keyof AppSettings]: AppSettings[K] extends V ? K : never }[keyof AppSettings];

/** The settings of the colours of a card: the switch that lets it follow the app, and the two sliders. */
export interface ColorKeys {
  readonly follow: KeyOf<boolean>;
  readonly primary: KeyOf<number>;
  readonly secondary: KeyOf<number>;
}

/**
 * The colours the card shows.
 * @param settings the settings with the user's own colours
 * @param keys the settings of the colours
 * @param app the colours of the app
 * @returns those of the app while the card follows them, else the user's own
 */
export function cardColors(
  settings: Pick<AppSettings, KeyOf<boolean> | KeyOf<number>>,
  keys: ColorKeys,
  app: AppStyle,
): AppStyle {
  return settings[keys.follow]
    ? app
    : { primary: settings[keys.primary], secondary: settings[keys.secondary] };
}
