/**
 * The accent colour of Windows in the renderer: asked from the main process once at startup and
 * relayed when the user picks another one in the Windows settings. Both answers are validated here
 * (they come over IPC); anything that is not a colour counts as "Windows gave none".
 */

import { setWindowAccent } from "./appThemeForm";
import { logger, systemBridge } from "./elements";
import { ipcErrorMessage } from "./ipcErrors";
import { AccentColorResultSchema } from "../shared/appearance/windowColors";

/**
 * Ask the main process for the accent colour of Windows.
 * @returns the colour as `RRGGBBAA`, or null when there is none or it could not be read
 */
export async function loadWindowAccent(): Promise<string | null> {
  try {
    return AccentColorResultSchema.catch(null).parse(await systemBridge.getAccentColor());
  } catch (error) {
    logger.warn(`The Windows accent color could not be read: ${ipcErrorMessage(error)}`);
    return null;
  }
}

/** Follow the accent colour of Windows while the user changes it. */
export function wireWindowAccent(): void {
  systemBridge.onAccentColorChanged((color) => {
    setWindowAccent(AccentColorResultSchema.catch(null).parse(color));
  });
}
