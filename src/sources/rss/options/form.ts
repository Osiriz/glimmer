/**
 * The saved settings in the RSS form (feeds, colours, time per page): reading them as validated values and
 * showing them. Kept apart from options.ts so the settings module can use it without an import cycle (options.ts saves
 * the settings).
 */

import {
  rssAppColorsCheckbox,
  rssHue2Range,
  rssHueRange,
  rssPageSecondsSelect,
  rssSwatch,
  rssSwatch2,
  rssThemeSelect,
} from "./elements";
import type { AppStyle } from "../../../shared/appearance/appTheme";
import { createCardColors } from "../../../sourcekit/options/cardColors";
import { RSS_DEFAULT_PAGE_SECONDS, RSS_DEFAULT_STYLE, RssPageSecondsSchema } from "../model";
import type { RssPageSeconds } from "../model";
import type { RssSettings } from "../settings";
import { showRssFeeds } from "./feedList";
import { rssState } from "./state";

/** The colours of the form. */
export const rssColors = createCardColors(
  {
    hueRange: rssHueRange,
    hue2Range: rssHue2Range,
    themeSelect: rssThemeSelect,
    appColorsCheckbox: rssAppColorsCheckbox,
    swatch: rssSwatch,
    swatch2: rssSwatch2,
  },
  RSS_DEFAULT_STYLE,
);

/**
 * The time per page picked in the form.
 * @returns 30, 60 or 100 (the default for an unreadable value)
 */
export function readRssPageSeconds(): RssPageSeconds {
  return RssPageSecondsSchema.catch(RSS_DEFAULT_PAGE_SECONDS).parse(Number(rssPageSecondsSelect.value));
}

/**
 * Read the settings from the form.
 * @returns the settings to save: the user's own colours, also while the ones of the app are shown
 */
export function readRssSettings(): RssSettings {
  const { hue, hue2, theme } = rssColors.saved();
  return {
    rssFeeds: rssState.feeds,
    rssHue: hue,
    rssHue2: hue2,
    rssTheme: theme,
    rssPageSeconds: readRssPageSeconds(),
    rssUseAppColors: rssColors.followsApp(),
  };
}

/**
 * Show saved settings in the form.
 * @param saved the saved settings
 * @param appStyle the colours of the app (shown while the card follows them)
 */
export function showRssSettings(saved: RssSettings, appStyle: AppStyle): void {
  rssState.feeds = saved.rssFeeds;
  showRssFeeds(saved.rssFeeds);
  rssPageSecondsSelect.value = String(saved.rssPageSeconds);
  rssColors.show(
    { hue: saved.rssHue, hue2: saved.rssHue2, theme: saved.rssTheme },
    saved.rssUseAppColors,
    appStyle,
  );
}
