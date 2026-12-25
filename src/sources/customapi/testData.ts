/** Invented setups for the tests of the Custom API source. */

import type { Alert, CustomapiSetup, Display, Field, NumberFormat, Path } from "./model";

/** Nothing is drawn as a warning. */
export const NO_ALERT: Alert = { when: "above", warn: null, critical: null };
const PLAIN: NumberFormat = { type: "plain", unit: "", factor: 1, decimals: null };

/**
 * A path of names.
 * @param keys the names
 * @returns the path
 */
export const pathOf = (...keys: string[]): Path => keys.map((key) => ({ step: "key", key }));

/**
 * How a number is shown.
 * @param show as a figure, a bar or a graph
 * @param changes what differs from a plain number without limits
 * @returns the display
 */
export function numberDisplay(
  show: "figure" | "bar" | "graph",
  changes: Partial<Extract<Display, { kind: "number" }>> = {},
): Display {
  return { kind: "number", show, format: PLAIN, min: null, max: null, alert: NO_ALERT, ...changes };
}

/**
 * A setup with one card of single values.
 * @param fields the values
 * @param intervalS the interval
 * @returns the setup
 */
export function valuesSetup(fields: Field[], intervalS = 30): CustomapiSetup {
  return { title: "Home", intervalS, cards: [{ type: "values", title: "Solar", fields }] };
}
