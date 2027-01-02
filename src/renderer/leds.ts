/**
 * The LEDs on the back of the connected display: they take the primary colour the window shows (the user's own, the one of
 * Windows or the one of the colour cycle), dimmed by their own slider. A display without LEDs is left alone.
 */

import { ledColor } from "../shared/appearance/ledColor";
import { readAppStyle } from "./appThemeForm";
import { connection } from "./connectionMachine";
import { ledRange, logger } from "./elements";
import { state } from "./state";

/** Send the colour of the moment to the LEDs; nothing happens without a connected display that has them. Only the
 *  connected phase counts: while closing `state.lcd` is still set, and a step of the colour cycle would light the LEDs
 *  again after `screenOff`; while connecting the init sequence owns the display. */
export async function applyLeds(): Promise<void> {
  const { lcd } = state;
  if (connection.phase.kind !== "connected" || !lcd?.setLedColor || !lcd.capabilities.leds) return;
  try {
    await lcd.setLedColor(ledColor(readAppStyle().primary, Number(ledRange.value)));
  } catch (error) {
    // The send loop notices a lost link itself.
    logger.warn(`The color of the LEDs could not be sent: ${error}`);
  }
}
