/** The listeners of the colour part of a source's form (cardColors.ts): recolour the running card and save the settings. */

import { onAppStyleChange, readAppStyle } from "../../renderer/appThemeForm";
import { saveSettings } from "../../renderer/settings";
import type { CardColors } from "./cardColors";
import type { CardTheme } from "../../shared/appearance/cardStyle";

/** The part of a source's bridge that recolours its card. */
export interface CardStyleBridge {
  setStyle(hue: number, hue2: number, theme: CardTheme): void;
}

/**
 * Wire the sliders, the theme and the "use the app colors" box.
 * @param colors the colour part of the form
 * @param bridge the source's bridge
 */
export function wireCardColors(colors: CardColors, bridge: CardStyleBridge): void {
  const { hueRange, hue2Range, themeSelect, appColorsCheckbox } = colors.controls;
  /** Send the shown colours to the card (no new request). */
  const sendStyle = (): void => {
    const { hue, hue2, theme } = colors.shown();
    bridge.setStyle(hue, hue2, theme);
  };
  /** Send the shown colours to the card and save the settings. */
  const applyStyle = (): void => {
    sendStyle();
    saveSettings();
  };
  // Dragging only previews the colour; the card is recoloured on release (every repaint
  // of the whole screen costs about two seconds on the serial link).
  for (const range of [hueRange, hue2Range]) {
    range.addEventListener("input", () => colors.paint());
    range.addEventListener("change", applyStyle);
  }
  themeSelect.addEventListener("change", () => {
    colors.paint();
    applyStyle();
  });
  // The box shows the colours of the app (locked) or brings the picked ones back; the card follows.
  appColorsCheckbox.addEventListener("change", () => {
    colors.sync(readAppStyle());
    applyStyle();
  });
  // The colours of the app changed (a slider, Windows, the default colours): follow them while the box is ticked.
  // A step of the colour cycle only recolours the card, nothing is saved at its pace (D73).
  onAppStyleChange((appStyle, isCycleStep) => {
    if (!colors.followsApp()) return;
    colors.sync(appStyle);
    if (isCycleStep) sendStyle();
    else applyStyle();
  });
}
