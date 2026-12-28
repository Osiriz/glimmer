/** Invented setups for the tests of the Custom API source. */

import { PLAIN_ENTRIES } from "./constants";
import { NEW_CARD_LOOK } from "./ownCards";
import type { OwnCard } from "./ownCards";
import type {
  Alert,
  CustomapiSetup,
  EntriesDisplay,
  Field,
  NumberDisplay,
  NumberFormat,
  Path,
} from "./model";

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
  changes: Partial<NumberDisplay> = {},
): NumberDisplay {
  return {
    kind: "number",
    show,
    format: PLAIN,
    min: null,
    max: null,
    alert: NO_ALERT,
    unknown: null,
    ...changes,
  };
}

/**
 * A setup with one card.
 * @param fields the values
 * @param intervalS the interval
 * @returns the setup
 */
export function valuesSetup(fields: Field[], intervalS = 30): CustomapiSetup {
  return { title: "Home", intervalS, cards: [{ type: "values", title: "Solar", fields }] };
}

/**
 * How a list is shown.
 * @param changes what differs from a table with the attribute `name` alone
 * @returns the display
 */
export function entriesDisplay(changes: Partial<EntriesDisplay> = {}): EntriesDisplay {
  const name: EntriesDisplay["name"] = { path: pathOf("name"), display: { kind: "text" } };
  return { ...PLAIN_ENTRIES, show: "table", name, ...changes };
}

/**
 * An own card with one value.
 * @param id its id
 * @param title its name
 * @param changes what differs from the look of a new card
 * @returns the card
 */
export function ownCard(id: string, title = "Home", changes: Partial<OwnCard> = {}): OwnCard {
  const setup = valuesSetup([{ label: "Power", path: pathOf("power"), display: { kind: "text" } }]);
  return { id, setup: { ...setup, title }, ...NEW_CARD_LOOK, ...changes };
}

/**
 * An own card as a newer version could save it: one of its values is shown in a way this version does not know.
 * @param id its id
 * @param title its name
 * @returns what is in the settings file
 */
export function newerCard(id: string, title = "Newer"): object {
  const card = ownCard(id, title);
  const field = { label: "Load", path: pathOf("load"), display: { kind: "number", visual: "bars" } };
  return {
    ...card,
    setup: { ...card.setup, note: "x", cards: [{ type: "values", title: "", fields: [field] }] },
  };
}
