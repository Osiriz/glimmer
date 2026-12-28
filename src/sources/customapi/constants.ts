/**
 * The limits of the Custom API source and the displays a new value starts with. Without the schemas, so that who only
 * reads an answer (the website) does not bundle Zod.
 */

import type { EntriesDisplay, NumberDisplay } from "./model";

/** The most cards on the display. */
export const CUSTOMAPI_MAX_CARDS = 4;
/** The most fields of a card. */
export const CUSTOMAPI_MAX_FIELDS = 8;
/** The most attributes of an entry a list shows beside its name. */
export const CUSTOMAPI_MAX_COLUMNS = 6;
/** The most expressions: one for each value, and for the name and the attributes of each list. */
export const CUSTOMAPI_MAX_PATTERNS =
  CUSTOMAPI_MAX_CARDS * CUSTOMAPI_MAX_FIELDS * (1 + CUSTOMAPI_MAX_COLUMNS);
/** The colours a text can be shown as, the most alarming first. */
export const DOT_COLORS = ["red", "orange", "yellow", "purple", "blue", "green", "gray"] as const;
/** The most texts with a colour of their own. */
export const CUSTOMAPI_MAX_COLORS = 12;
/** The most conditions for the entries of a list. */
export const CUSTOMAPI_MAX_FILTERS = 5;
/** The most rows of a list the card carries; the page shows as many as its size holds. */
export const CUSTOMAPI_MAX_ROWS = 40;
/** Longest name of a card, a field or the whole source. */
export const CUSTOMAPI_NAME_MAX_LENGTH = 40;
/** Longest note about how to set a source up. */
export const CUSTOMAPI_NOTE_MAX_LENGTH = 1000;
/** Longest name or value in a path. */
export const CUSTOMAPI_KEY_MAX_LENGTH = 200;
/** The most steps of a path. */
export const CUSTOMAPI_MAX_STEPS = 12;
/** Longest unit. */
export const CUSTOMAPI_UNIT_MAX_LENGTH = 12;
/** The ends of a bar without limits of its own. */
export const BAR_MIN = 0;
export const BAR_MAX = 100;
/** How one number is made of the entries of a list. */
export const CALCULATIONS = ["count", "max", "min", "avg", "sum"] as const;
/** Longest text on the card. */
export const CUSTOMAPI_TEXT_MAX_LENGTH = 200;
/** A number as it is, the display a detected number starts with. */
export const PLAIN_FIGURE: NumberDisplay = {
  kind: "number",
  show: "figure",
  format: { type: "plain", unit: "", factor: 1, decimals: null },
  min: null,
  max: null,
  alert: { when: "above", warn: null, critical: null },
  unknown: null,
};

/** The looks of a number that are full or empty. The others with an end have an axis. */
const FILLED_LOOKS: ReadonlySet<NumberDisplay["show"]> = new Set(["bar", "segments", "ring"]);

/**
 * Whether a look of a number is full at one end and empty at the other, as a bar is.
 * @param show the look
 * @returns false for a figure and for what has an axis
 */
export const isFilledLook = (show: NumberDisplay["show"]): boolean => FILLED_LOOKS.has(show);

/** The number of entries of a list, the display with nothing picked yet. */
export const PLAIN_ENTRIES: EntriesDisplay = {
  kind: "entries",
  form: "list",
  show: "single",
  filters: [],
  sort: null,
  name: { path: [], display: { kind: "text" } },
  columns: [],
  fn: "count",
  of: [],
  number: PLAIN_FIGURE,
};
