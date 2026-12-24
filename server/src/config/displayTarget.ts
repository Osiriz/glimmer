/**
 * What `DISPLAY_PATH` names:
 *
 * - a device path (`/dev/ttyACM0`, `/dev/serial/by-id/…`): the panel mapped into the container (variant A);
 * - `auto`: the panel found by the sysfs scan (variant B, `/dev` bound into the container);
 * - `simulated:<inches>`: a simulated display of D50 (`3.5`, `5` or `7`) that writes its picture as a PNG file into
 *   the data folder; for developers and the CI, never needed by a user.
 */

import type { DisplaySize } from "../../../src/shared/display/panelDriver";
import { SIMULATED_DISPLAYS } from "../../../src/shared/display/simulatedDisplay";

/** The parsed `DISPLAY_PATH`. */
export type DisplayTarget =
  | { readonly kind: "serial"; readonly path: string }
  | { readonly kind: "auto" }
  | { readonly kind: "simulated"; readonly inches: string; readonly size: DisplaySize };

const SIMULATED_PREFIX = "simulated:";

/**
 * Parse `DISPLAY_PATH`.
 * @param value the variable (already trimmed and not empty)
 * @returns the target, or null when it is neither an absolute path, `auto` nor a known simulated display
 */
export function parseDisplayTarget(value: string): DisplayTarget | null {
  if (value === "auto") return { kind: "auto" };
  if (value.startsWith(SIMULATED_PREFIX)) {
    const inches = value.slice(SIMULATED_PREFIX.length);
    const display = SIMULATED_DISPLAYS.find((candidate) => candidate.inches === inches);
    return display ? { kind: "simulated", inches: display.inches, size: display.size } : null;
  }
  return value.startsWith("/") ? { kind: "serial", path: value } : null;
}
