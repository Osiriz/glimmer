/**
 * The persisted fields of the RSS form (colour slider, "use the app color" box, theme): reading them as
 * validated values and writing saved values back. While the box is ticked the slider shows the colour of
 * the app and is locked; the colour the user picked is remembered, saved and comes back when the box is
 * turned off. Kept apart from options.ts so the settings module can use it without an import cycle (options.ts
 * saves the settings).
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
import { createColorFollower } from "../../../renderer/colorFollowLogic";
import { cardColorsFromApp } from "../../../shared/appearance/appTheme";
import type { AppStyle } from "../../../shared/appearance/appTheme";
import { HueSchema, CardThemeSchema } from "../../../shared/appearance/cardStyle";
import type { CardStyle } from "../../../shared/appearance/cardStyle";
import { cardPalette } from "../../../sourcekit/cardPalette";
import { RSS_DEFAULT_PAGE_SECONDS, RSS_DEFAULT_STYLE, RssPageSecondsSchema } from "../model";
import type { RssPageSeconds } from "../model";
import type { RssSettings } from "../settings";
import { showRssFeeds } from "./feedList";
import { rssState } from "./state";

/**
 * The colours shown in the form: the picked or app colours and the theme.
 * @returns the two slider positions and theme (defaults for unreadable values)
 */
export function readRssStyle(): CardStyle {
  return {
    hue: HueSchema.catch(RSS_DEFAULT_STYLE.hue).parse(Number(rssHueRange.value)),
    hue2: HueSchema.catch(RSS_DEFAULT_STYLE.hue2).parse(Number(rssHue2Range.value)),
    theme: CardThemeSchema.catch(RSS_DEFAULT_STYLE.theme).parse(rssThemeSelect.value),
  };
}

/**
 * The time per page picked in the form.
 * @returns 30, 60 or 100 (the default for an unreadable value)
 */
export function readRssPageSeconds(): RssPageSeconds {
  return RssPageSecondsSchema.catch(RSS_DEFAULT_PAGE_SECONDS).parse(Number(rssPageSecondsSelect.value));
}

/** Paint the swatches next to the colour sliders in the accent colours of the card. */
export function updateRssSwatch(): void {
  const palette = cardPalette(readRssStyle());
  rssSwatch.style.background = palette["--accent"];
  rssSwatch2.style.background = palette["--accent-2"];
}

const follower = createColorFollower<Pick<CardStyle, "hue" | "hue2">>({
  read: () => {
    const { hue, hue2 } = readRssStyle();
    return { hue, hue2 };
  },
  write: (colors) => {
    rssHueRange.value = String(colors.hue);
    rssHue2Range.value = String(colors.hue2);
    updateRssSwatch();
  },
  lock: (locked) => {
    rssHueRange.disabled = locked;
    rssHue2Range.disabled = locked;
  },
});

/**
 * The colours to save: the colours the user picked (also while the colours of the app are shown) and the theme.
 * @returns the two slider positions and theme
 */
export function readRssSavedStyle(): CardStyle {
  return { ...follower.saved(), theme: readRssStyle().theme };
}

/**
 * Whether the card takes the colours of the app.
 * @returns the state of the "use the app colors" box
 */
export function readRssFollowsApp(): boolean {
  return rssAppColorsCheckbox.checked;
}

/**
 * Show the colours that belong to the state of the box: the ones of the app, or the user's own.
 * @param appStyle the colours of the app
 */
export function syncRssColors(appStyle: AppStyle): void {
  follower.sync(rssAppColorsCheckbox.checked, cardColorsFromApp(appStyle));
}

/**
 * Read the settings from the form.
 * @returns the settings to save: the user's own colours, also while the ones of the app are shown
 */
export function readRssSettings(): RssSettings {
  const { hue, hue2, theme } = readRssSavedStyle();
  return {
    rssFeeds: rssState.feeds,
    rssHue: hue,
    rssHue2: hue2,
    rssTheme: theme,
    rssPageSeconds: readRssPageSeconds(),
    rssUseAppColors: readRssFollowsApp(),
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
  rssThemeSelect.value = saved.rssTheme;
  rssPageSecondsSelect.value = String(saved.rssPageSeconds);
  rssAppColorsCheckbox.checked = saved.rssUseAppColors;
  follower.load({ hue: saved.rssHue, hue2: saved.rssHue2 });
  syncRssColors(appStyle);
}
