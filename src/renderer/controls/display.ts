/** Display controls: model, orientation and backlight brightness. */

import { BRIGHTNESS_MAX, parseDisplayModel } from "../../shared/settings";
import { backlightLevel } from "../../shared/display/panelDriver";
import { onAppStyleChange } from "../appThemeForm";
import { applyOrientation } from "../applyOrientation";
import { reconnectWithModel } from "../connection";
import { handshakeGate } from "../handshakeGate";
import { applyLeds } from "../leds";
import {
  brightnessRange,
  brightnessReadout,
  btnOrient,
  displayModelSelect,
  ledRange,
  ledReadout,
  logger,
} from "../elements";
import { clampBrightness, formatBrightnessReadout } from "../format";
import { saveSettings, updateMeta } from "../settings";
import { state } from "../state";
import { showSettingsProblem } from "./settingsStatus";

/** Wire the model, the orientation button and the two brightness sliders; the LEDs also follow the colours of the app. */
export function wireDisplayControls(): void {
  onAppStyleChange(() => void applyLeds());
  ledRange.addEventListener("input", () => {
    ledReadout.textContent = `${ledRange.value}%`;
  });
  ledRange.addEventListener("change", () => {
    saveSettings();
    void applyLeds();
  });

  displayModelSelect.addEventListener("change", () => {
    state.displayModel = parseDisplayModel(displayModelSelect.value);
    saveSettings();
    logger.info(`Display model: ${state.displayModel}.`);
    // Picking a model lets a display be asked again that did not identify itself.
    handshakeGate.allowAgain();
    void reconnectWithModel();
  });

  btnOrient.addEventListener("click", async () => {
    if (!state.lcd) return;
    try {
      await applyOrientation();
    } catch (error) {
      // e.g. USB link dropped mid-command; the send loop/disconnect event
      // drives the reconnect, here we only report the failed user action.
      logger.error(`Orientation could not be sent: ${error}`);
      showSettingsProblem("sendFailed");
      return;
    }
    showSettingsProblem(null);
    saveSettings();
    updateMeta();
    logger.info("Orientation sent.");
  });

  brightnessRange.addEventListener("input", () => {
    brightnessReadout.textContent = formatBrightnessReadout(brightnessRange.value);
    updateMeta();
  });
  brightnessRange.addEventListener("change", async () => {
    const level = clampBrightness(Number(brightnessRange.value));
    brightnessRange.value = String(level);
    brightnessReadout.textContent = formatBrightnessReadout(level);
    updateMeta();
    // The next connection sends it.
    if (!state.lcd) return saveSettings();
    try {
      await state.lcd.setBrightness(backlightLevel(state.lcd.capabilities, level));
    } catch (error) {
      logger.error(`Brightness could not be sent: ${error}`);
      showSettingsProblem("sendFailed");
      return;
    }
    showSettingsProblem(null);
    saveSettings();
    logger.info(`Brightness set to ${level}%${level >= BRIGHTNESS_MAX ? " (capped at the maximum)" : ""}.`);
  });
}
