/**
 * What `DISPLAY_PATH` names:
 *
 * - a device path (`/dev/ttyACM0`, `/dev/serial/by-id/…`): the panel mapped into the container (variant A);
 * - `auto`: the panel found by the sysfs scan (variant B, `/dev` bound into the container);
 * - `simulated:<inches>`: a simulated display of D50 (one of {@link SIMULATED_INCHES}) that writes its picture as a PNG file into
 *   the data folder; for developers and the CI, never needed by a user.
 */

import type { DisplaySize } from "../../../src/shared/display/panelDriver";
import { SIMULATED_DISPLAYS } from "../../../src/shared/display/simulatedDisplay";

/** The parsed `DISPLAY_PATH`. */
export type DisplayTarget =
  | { readonly kind: "serial"; readonly path: string }
  | { readonly kind: "auto" }
  | {
      readonly kind: "simulated";
      readonly inches: string;
      readonly size: DisplaySize;
      readonly round?: true;
    };

/** The longest side the simulated panel of the server takes: the coordinates of the Rev A protocol have 10 bits. */
const SIMULATED_MAX_SIDE = 1024;

/** The simulated displays the server offers; the app has bigger ones, too. */
const OFFERED = SIMULATED_DISPLAYS.filter(({ size }) => size.height <= SIMULATED_MAX_SIDE);

/** Their diagonals. */
export const SIMULATED_INCHES: readonly string[] = OFFERED.map(({ inches }) => inches);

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
    const display = OFFERED.find((candidate) => candidate.inches === inches);
    return display ? { kind: "simulated", ...display } : null;
  }
  return value.startsWith("/") ? { kind: "serial", path: value } : null;
}
