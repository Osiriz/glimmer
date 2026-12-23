/** Display calibration controls: orientation and backlight brightness. */

import { BRIGHTNESS_MAX } from "../../shared/settings";
import { applyOrientation } from "../connection";
import { brightnessRange, brightnessReadout, btnOrient, logger } from "../elements";
import { clampBrightness, formatBrightnessReadout } from "../format";
import { saveSettings, updateMeta } from "../settings";
import { state } from "../state";
import { showSettingsProblem } from "./settingsStatus";

/** Wire the orientation button and the brightness slider. */
export function wireDisplayControls(): void {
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
    if (!state.lcd) return;
    try {
      await state.lcd.setBrightness(level);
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
