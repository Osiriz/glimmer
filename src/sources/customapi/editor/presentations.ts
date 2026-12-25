/** How the user picks the look of a value: one list of looks, and for a number one list of formats. */

import type { DataValue } from "../answer";
import { CUSTOMAPI_KEY_MAX_LENGTH, CUSTOMAPI_UNIT_MAX_LENGTH } from "../model";
import type { Display, NumberFormat } from "../model";
import { scalarText } from "../paths";
import { numberOf } from "../values";

export type NumberDisplay = Extract<Display, { kind: "number" }>;

/** The looks by the type of the value, in the order of the dropdown. */
export const PRESENTATION_GROUPS = [
  { type: "number", looks: ["figure", "bar", "graph"] },
  { type: "boolean", looks: ["good", "bad", "neutral"] },
  { type: "text", looks: ["text", "status"] },
  { type: "time", looks: ["relative", "clock", "date"] },
  { type: "list", looks: ["count"] },
] as const;
export type Presentation = (typeof PRESENTATION_GROUPS)[number]["looks"][number];

/** The formats of a number, in the order of the dropdown. */
export const FORMATS = ["plain", "bytes", "bytesPerSecond", "ms", "s", "min", "h"] as const;
export type FormatName = (typeof FORMATS)[number];

/** The start of a number with a unit. */
const PLAIN_NUMBER_DISPLAY: NumberDisplay = {
  kind: "number",
  show: "figure",
  format: { type: "plain", unit: "", factor: 1, decimals: null },
  min: null,
  max: null,
  alert: { when: "above", warn: null, critical: null },
};

/**
 * The look of a display.
 * @param display the display
 * @returns its entry in the dropdown
 */
export function presentationOf(display: Display): Presentation {
  switch (display.kind) {
    case "number":
    case "time":
      return display.show;
    case "boolean":
      return display.meaning;
    default:
      return display.kind;
  }
}

/**
 * The unit behind a number that comes as a text.
 * @param value the value of the sample
 * @returns the unit, empty when there is none
 */
function unitIn(value: DataValue | undefined): string {
  if (typeof value !== "string" || numberOf(value) === null) return "";
  const unit = value.trim().replace(/^[+-]?[\d.,]+(?:e[+-]?\d+)?\s*/i, "");
  return unit.length <= CUSTOMAPI_UNIT_MAX_LENGTH ? unit : "";
}

/**
 * Give a value another look. A number keeps its format and its limits.
 * @param display the display now
 * @param look the picked look
 * @param value the value of the sample
 * @returns the new display
 */
export function withPresentation(
  display: Display,
  look: Presentation,
  value: DataValue | undefined,
): Display {
  switch (look) {
    case "figure":
    case "bar":
    case "graph": {
      if (display.kind === "number") return { ...display, show: look };
      const format: NumberFormat = { type: "plain", unit: unitIn(value), factor: 1, decimals: null };
      return { ...PLAIN_NUMBER_DISPLAY, show: look, format };
    }
    case "good":
    case "bad":
    case "neutral":
      return { kind: "boolean", meaning: look };
    case "relative":
    case "clock":
    case "date":
      return { kind: "time", show: look };
    case "status":
      // Most often everything is fine while the user sets it up.
      return { kind: "status", good: (scalarText(value) ?? "").slice(0, CUSTOMAPI_KEY_MAX_LENGTH) };
    case "text":
    case "count":
      return { kind: look };
  }
}

/**
 * The format of a number.
 * @param format the format
 * @returns its entry in the dropdown
 */
export function formatName(format: NumberFormat): FormatName {
  if (format.type === "plain") return "plain";
  if (format.type === "duration") return format.unit;
  return format.perSecond ? "bytesPerSecond" : "bytes";
}

/**
 * The format for an entry of the dropdown.
 * @param name the entry
 * @returns the format
 */
export function formatOf(name: FormatName): NumberFormat {
  if (name === "plain") return PLAIN_NUMBER_DISPLAY.format;
  if (name === "bytes" || name === "bytesPerSecond") {
    return { type: "bytes", perSecond: name === "bytesPerSecond" };
  }
  return { type: "duration", unit: name };
}

/**
 * Read a number the user typed.
 * @param text the text; a comma may be the decimal separator
 * @returns the number, null for an empty text, undefined for anything else
 */
export function typedNumber(text: string): number | null | undefined {
  const typed = text.trim().replace(",", ".");
  if (typed === "") return null;
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d{1,2})?$/i.test(typed) ? Number(typed) : undefined;
}
