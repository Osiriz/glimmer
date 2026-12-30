/**
 * Simulated displays for developers (D50): ports in the port dropdown of an unpackaged build that behave
 * like an opened Rev A panel of a chosen size (also of sizes no Rev A panel has) but send nothing anywhere. This module holds the list of
 * sizes and recognizes such a port again; the port object itself is made in renderer/simulatedPort.ts.
 */

import type { PortLike } from "./deviceMatcher";
import { TURING_3_5_SIZE, type DisplaySize } from "./panelDriver";

/** One simulated panel. */
export interface SimulatedDisplay {
  /** The diagonal in inches, as text (also the stable part of the port's serial number). */
  readonly inches: string;
  /** The size in portrait. */
  readonly size: DisplaySize;
  /** A round display: the preview shows it round. */
  readonly round?: true;
}

/** The sizes the content has to fit: the usual ones, and the round, the square, the longest and the biggest of the others. */
export const SIMULATED_DISPLAYS: readonly SimulatedDisplay[] = [
  { inches: "3.5", size: TURING_3_5_SIZE },
  { inches: "5", size: { width: 480, height: 800 } },
  { inches: "7", size: { width: 600, height: 1024 } },
  { inches: "2.1", size: { width: 480, height: 480 }, round: true },
  { inches: "2.8", size: { width: 480, height: 480 }, round: true },
  { inches: "3.4", size: { width: 480, height: 480 } },
  { inches: "4.6", size: { width: 320, height: 960 } },
  { inches: "8", size: { width: 800, height: 1280 } },
  { inches: "8.8", size: { width: 480, height: 1920 } },
  { inches: "6.8", size: { width: 1080, height: 2320 } },
  { inches: "14.5", size: { width: 720, height: 2560 } },
];

const SIMULATED_SERIAL_PREFIX = "SIMULATED-";

/**
 * The serial number a simulated port reports; it is how the app recognizes the port again.
 * @param display the simulated panel
 * @returns the serial number
 */
export function simulatedSerialNumber(display: SimulatedDisplay): string {
  return `${SIMULATED_SERIAL_PREFIX}${display.inches}`;
}

/**
 * The simulated panel behind a port.
 * @param port the port, real or simulated
 * @returns the panel, or null for a real port
 */
export function simulatedDisplayOf(port: PortLike): SimulatedDisplay | null {
  const serialNumber = port.getInfo().serialNumber;
  return SIMULATED_DISPLAYS.find((display) => simulatedSerialNumber(display) === serialNumber) ?? null;
}

/**
 * A simulated panel as text.
 * @param display the simulated panel
 * @returns for example `Simulated 5" display (480×800)` or `Simulated 2.1" round display (480×480)`
 */
export function describeSimulatedDisplay(display: SimulatedDisplay): string {
  const shape = display.round ? " round" : "";
  return `Simulated ${display.inches}"${shape} display (${display.size.width}×${display.size.height})`;
}
