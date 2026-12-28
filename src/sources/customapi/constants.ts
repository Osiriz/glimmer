/**
 * The limits of the Custom API source and the displays a new value starts with. Without the schemas, so that who only
 * reads an answer (the website) does not bundle Zod.
 */

import type { Display, EntriesDisplay, NumberDisplay, StateDisplay } from "./model";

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
/**
 * The largest setup in bytes: with its address it has to fit into one request of the configuration page. One of 0.19.0
 * grows when it is converted (up to 40,000 bytes before), and it still has to start and to be saved.
 */
export const CUSTOMAPI_SETUP_MAX_BYTES = 55_000;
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

/** What there is to know about a look of a number. */
interface NumberLook {
  /** Whether it is full at one end and empty at the other, as a bar is. */
  readonly filled: boolean;
  /** Whether it shows the time before, on an axis. */
  readonly overTime: boolean;
  /** Whether an entry of a list can have it; otherwise a bar takes its place. */
  readonly inList: boolean;
  /** Whether its number is written beside it, large or small. */
  readonly hasSize: boolean;
}

/** All looks of a number. A new one has to say here what it is. */
export const NUMBER_LOOKS: Readonly<Record<NumberDisplay["show"], NumberLook>> = {
  figure: { filled: false, overTime: false, inList: true, hasSize: true },
  bar: { filled: true, overTime: false, inList: true, hasSize: true },
  segments: { filled: true, overTime: false, inList: true, hasSize: true },
  ring: { filled: true, overTime: false, inList: false, hasSize: false },
  graph: { filled: false, overTime: true, inList: false, hasSize: true },
  area: { filled: false, overTime: true, inList: false, hasSize: true },
  history: { filled: false, overTime: true, inList: false, hasSize: true },
};

/**
 * Whether a value is shown as a state.
 * @param display how it is shown
 * @returns true for a yes or no and for a text with a dot or as one
 */
export const isState = (display: Display): display is StateDisplay =>
  display.kind === "boolean" || display.kind === "status" || display.kind === "colors";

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
