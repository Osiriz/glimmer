/**
 * Settings dialog: open/close behaviour, the colours of the window (two colour sliders, the Windows
 * colours, the colour cycle and the button that restores the defaults) and the dark mode.
 */

import {
  appColorCycleCheckbox,
  appColorsResetBtn,
  appPrimaryRange,
  appSecondaryRange,
  appWindowColorsCheckbox,
  darkModeCheckbox,
  darkModeFromInput,
  darkModeToInput,
  settingsCloseBtn,
  settingsDialog,
  settingsOpenBtn,
} from "../elements";
import {
  applyAppTheme,
  colorCycleToggled,
  notifyAppStyleChange,
  resetAppColors,
  windowColorsToggled,
} from "../appThemeForm";
import { darkModeChanged } from "../darkModeForm";
import { saveSettings } from "../settings";
import { wireImageRetention } from "./imageRetention";
import { wireModalDialog } from "./modalDialog";

/** Wire the dialog and its sliders. */
export function wireSettingsDialog(): void {
  wireModalDialog(settingsDialog, settingsOpenBtn, settingsCloseBtn);
  wireImageRetention();

  // The window is repainted while a slider moves (nothing is sent to the display); the colours are
  // saved when it is released, and only then the cards that follow them are recoloured (every repaint
  // of the whole screen costs about two seconds on the serial link).
  for (const range of [appPrimaryRange, appSecondaryRange]) {
    range.addEventListener("input", applyAppTheme);
    range.addEventListener("change", () => {
      saveSettings();
      notifyAppStyleChange();
    });
  }

  // The window shows the colours of Windows (sliders locked) or the colours the user picked.
  appWindowColorsCheckbox.addEventListener("change", () => {
    windowColorsToggled();
    saveSettings();
  });
  // The primary colour moves along the sliders every second (sliders locked), or the own colours come back.
  appColorCycleCheckbox.addEventListener("change", () => {
    colorCycleToggled();
    saveSettings();
  });
  // Back to the default colours, with the Windows colours and the colour cycle off.
  appColorsResetBtn.addEventListener("click", () => {
    resetAppColors();
    saveSettings();
  });

  // The dark mode: on or off, and the daily period. The next frame for the panel follows it (the loop notices).
  for (const control of [darkModeCheckbox, darkModeFromInput, darkModeToInput]) {
    control.addEventListener("change", () => {
      darkModeChanged();
      saveSettings();
    });
  }
}
