/**
 * The colour part of a source's form: the two colour sliders with their swatches, the theme and the "use the app
 * colors" box. While the box is ticked the sliders show the colours of the app and are locked; the colours the user
 * picked are remembered, saved and come back when the box is turned off. The listeners are in cardColorsWiring.ts,
 * because they save the settings, and the settings module uses this one (an import cycle).
 */

import { createColorFollower } from "../../renderer/colorFollowLogic";
import { cardColorsFromApp } from "../../shared/appearance/appTheme";
import type { AppStyle } from "../../shared/appearance/appTheme";
import { CardThemeSchema, HueSchema } from "../../shared/appearance/cardStyle";
import type { CardStyle } from "../../shared/appearance/cardStyle";
import { cardPalette } from "../cardPalette";

/** The controls of the form. */
export interface CardColorControls {
  readonly hueRange: EventTarget & Pick<HTMLInputElement, "value" | "disabled">;
  readonly hue2Range: EventTarget & Pick<HTMLInputElement, "value" | "disabled">;
  readonly themeSelect: EventTarget & Pick<HTMLSelectElement, "value">;
  readonly appColorsCheckbox: EventTarget & Pick<HTMLInputElement, "checked">;
  /** The patches next to the sliders. */
  readonly swatch: { readonly style: Pick<CSSStyleDeclaration, "background"> };
  readonly swatch2: { readonly style: Pick<CSSStyleDeclaration, "background"> };
}

/** The colours of one form. */
export interface CardColors {
  readonly controls: CardColorControls;
  /**
   * The colours the card gets: the picked ones or those of the app, and the theme.
   * @returns the two slider positions and the theme (defaults for unreadable values)
   */
  readonly shown: () => CardStyle;
  /**
   * The colours to save: the ones the user picked, also while those of the app are shown, and the theme.
   * @returns the two slider positions and the theme
   */
  readonly saved: () => CardStyle;
  /**
   * Whether the card takes the colours of the app.
   * @returns the state of the box
   */
  readonly followsApp: () => boolean;
  /** Paint the swatches in the accent colours of the card. */
  readonly paint: () => void;
  /**
   * Show the colours that belong to the state of the box: the ones of the app, or the user's own.
   * @param appStyle the colours of the app
   */
  readonly sync: (appStyle: AppStyle) => void;
  /**
   * Show saved settings.
   * @param saved the user's own colours and the theme
   * @param useAppColors whether the card takes the colours of the app
   * @param appStyle the colours of the app
   */
  readonly show: (saved: CardStyle, useAppColors: boolean, appStyle: AppStyle) => void;
}

/**
 * The colour part of a form.
 * @param controls its controls
 * @param defaults the look of the card for unreadable values
 * @returns what the form and its wiring do with the colours
 */
export function createCardColors(controls: CardColorControls, defaults: CardStyle): CardColors {
  const { hueRange, hue2Range, themeSelect, appColorsCheckbox, swatch, swatch2 } = controls;

  const shown = (): CardStyle => ({
    hue: HueSchema.catch(defaults.hue).parse(Number(hueRange.value)),
    hue2: HueSchema.catch(defaults.hue2).parse(Number(hue2Range.value)),
    theme: CardThemeSchema.catch(defaults.theme).parse(themeSelect.value),
  });

  const paint = (): void => {
    const palette = cardPalette(shown());
    swatch.style.background = palette["--accent"];
    swatch2.style.background = palette["--accent-2"];
  };

  const follower = createColorFollower<Pick<CardStyle, "hue" | "hue2">>({
    read: () => {
      const { hue, hue2 } = shown();
      return { hue, hue2 };
    },
    write: ({ hue, hue2 }) => {
      hueRange.value = String(hue);
      hue2Range.value = String(hue2);
      paint();
    },
    lock: (locked) => {
      hueRange.disabled = locked;
      hue2Range.disabled = locked;
    },
  });

  const sync = (appStyle: AppStyle): void =>
    follower.sync(appColorsCheckbox.checked, cardColorsFromApp(appStyle));

  return {
    controls,
    shown,
    saved: () => ({ ...follower.saved(), theme: shown().theme }),
    followsApp: () => appColorsCheckbox.checked,
    paint,
    sync,
    show: ({ hue, hue2, theme }, useAppColors, appStyle) => {
      themeSelect.value = theme;
      appColorsCheckbox.checked = useAppColors;
      follower.load({ hue, hue2 });
      sync(appStyle);
    },
  };
}
