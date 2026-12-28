/** How the user picks the look of a value: one list of looks, and for a number one list of formats. */

import type { DataValue } from "../answer";
import { PLACEHOLDER } from "../../../sourcekit/format";
import { lineOf } from "../body";
import { CUSTOMAPI_KEY_MAX_LENGTH, CUSTOMAPI_UNIT_MAX_LENGTH, DOT_COLORS, PLAIN_FIGURE } from "../constants";
import type { NumberDisplay, NumberFormat, ValueDisplay } from "../model";
import { scaled } from "../numbers";
import { scalarText } from "../paths";
import { extracted } from "../pattern";
import type { MatchRunner } from "../pattern";
import { numberOf } from "../values";

/** The looks of a single value by its type, in the order of the dropdown. */
export const PRESENTATION_GROUPS = [
  { type: "number", looks: ["figure", "bar", "segments", "ring", "graph", "area", "history"] },
  { type: "boolean", looks: ["good", "bad", "neutral"] },
  { type: "text", looks: ["text", "status", "colors"] },
  { type: "time", looks: ["relative", "clock", "date"] },
] as const;
/** The looks of a list. */
export const LIST_LOOKS = ["table", "tiles", "chart", "single"] as const;
/** What a value can be shown as; a list inside of an entry is only counted. */
export type Presentation = (typeof PRESENTATION_GROUPS)[number]["looks"][number] | "count";

/**
 * The expression that takes a part out of a text.
 * @param display the display
 * @returns the expression as an option of a display, nothing without one
 */
export function patternOf(display: ValueDisplay): { readonly pattern?: string } {
  const isText = display.kind === "text" || display.kind === "status" || display.kind === "colors";
  return isText && display.pattern ? { pattern: display.pattern } : {};
}

/**
 * Whether a state is shown with its history.
 * @param display the display
 * @returns the option of a display, nothing without a history
 */
export function historyOf(display: ValueDisplay): { readonly history?: true } {
  const isState = display.kind === "boolean" || display.kind === "status" || display.kind === "colors";
  return isState && display.history === true ? { history: true } : {};
}

/** The formats of a number, in the order of the dropdown. */
export const FORMATS = [
  "plain",
  "bytes",
  "kilobytes",
  "megabytes",
  "gigabytes",
  "bytesPerSecond",
  "kilobytesPerSecond",
  "megabytesPerSecond",
  "gigabytesPerSecond",
  "ms",
  "s",
  "min",
  "h",
] as const;
export type FormatName = (typeof FORMATS)[number];
const BYTE_NAMES = { B: "bytes", KB: "kilobytes", MB: "megabytes", GB: "gigabytes" } as const;

/**
 * The look of a display.
 * @param display the display
 * @returns its entry in the dropdown
 */
export function presentationOf(display: ValueDisplay): Presentation {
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
 * The units the values of an attribute carry in their texts, when they are not all the same: a number has one unit, so
 * "2 GB" beside "900 MB" would be shown, sorted and calculated as 2 MB.
 * @param values the values of the entries
 * @returns the different units, empty when there is at most one
 */
export function mixedUnits(values: readonly (DataValue | undefined)[]): readonly string[] {
  const units = new Set(values.map(unitIn).filter((unit) => unit !== ""));
  return units.size > 1 ? [...units] : [];
}

/** A text and the colour of its dot. */
export type TextColor = Extract<ValueDisplay, { kind: "colors" }>["colors"][number];
/** So many texts are taken from the sample at once, and only short ones: others are no states. */
const MAX_FOUND = 6;
const MAX_STATE_LENGTH = 24;

/**
 * The texts of the sample that have no colour yet, as the card writes them.
 * @param colors the texts with a colour
 * @param values the values of the sample
 * @param pattern the expression that takes a part out of them
 * @param match runs the expression
 * @returns the texts, each once
 */
export function textsWithoutColor(
  colors: readonly TextColor[],
  values: readonly (DataValue | undefined)[],
  pattern: string | undefined,
  match: MatchRunner,
): readonly string[] {
  const known = new Set(["", PLACEHOLDER, ...colors.map(({ text }) => lineOf(text).toLowerCase())]);
  return values
    .map((value) => lineOf(value, pattern, match))
    .filter((text) => {
      const isNew = !known.has(text.toLowerCase());
      known.add(text.toLowerCase());
      return isNew;
    });
}

/**
 * Give a text a colour that is not used yet.
 * @param colors the texts with a colour
 * @param text the text
 * @returns the texts with the new one at the end
 */
export function withColor(colors: readonly TextColor[], text: string): TextColor[] {
  const free = DOT_COLORS.find((color) => colors.every((each) => each.color !== color)) ?? "gray";
  return [...colors, { text, color: free }];
}

/**
 * The colours a text starts with: those of its status dot, or one for each text of the sample. The user knows what they
 * mean, so they are only a start.
 * @param display the display now
 * @param values the values of the sample
 * @param match runs the expression of a text
 * @returns the texts with their colours and the colour of all others
 */
function firstColors(
  display: ValueDisplay,
  values: readonly (DataValue | undefined)[],
  match: MatchRunner,
): Pick<Extract<ValueDisplay, { kind: "colors" }>, "colors" | "other"> {
  if (display.kind === "status") return { colors: [{ text: display.good, color: "green" }], other: "red" };
  const texts = textsWithoutColor([], values, patternOf(display).pattern, match);
  const isState = texts.length <= MAX_FOUND && texts.every((text) => text.length <= MAX_STATE_LENGTH);
  const start = isState && texts.length > 0 ? texts : [""];
  return { colors: start.reduce<TextColor[]>(withColor, []), other: "gray" };
}

/**
 * Give a value another look. A number keeps its format and its limits, a text its expression, a state its history.
 * @param display the display now
 * @param look the picked look
 * @param value the value of the sample
 * @param match runs the expression of a text
 * @param values all values of the sample, when there is more than one
 * @returns the new display
 */
export function withPresentation(
  display: ValueDisplay,
  look: Presentation,
  value: DataValue | undefined,
  match: MatchRunner,
  values: readonly (DataValue | undefined)[] = [value],
): ValueDisplay {
  switch (look) {
    case "figure":
    case "bar":
    case "segments":
    case "ring":
    case "graph":
    case "area":
    case "history": {
      if (display.kind === "number") return { ...display, show: look };
      const format: NumberFormat = { type: "plain", unit: unitIn(value), factor: 1, decimals: null };
      return { ...PLAIN_FIGURE, show: look, format };
    }
    case "good":
    case "bad":
    case "neutral":
      return { kind: "boolean", meaning: look, ...historyOf(display) };
    case "relative":
    case "clock":
    case "date":
      return { kind: "time", show: look };
    case "status": {
      const kept = patternOf(display);
      // Most often everything is fine while the user sets it up.
      const good = extracted(scalarText(value) ?? "", kept.pattern, match);
      return {
        kind: "status",
        good: good.slice(0, CUSTOMAPI_KEY_MAX_LENGTH),
        ...kept,
        ...historyOf(display),
      };
    }
    case "colors":
      if (display.kind === "colors") return display;
      return {
        kind: "colors",
        ...firstColors(display, values, match),
        ...patternOf(display),
        ...historyOf(display),
      };
    case "text":
      return { kind: "text", ...patternOf(display) };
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
  const name = BYTE_NAMES[format.unit];
  return format.perSecond ? `${name}PerSecond` : name;
}

/**
 * The format for an entry of the dropdown.
 * @param name the entry
 * @returns the format
 */
export function formatOf(name: FormatName): NumberFormat {
  switch (name) {
    case "plain":
      return PLAIN_FIGURE.format;
    case "bytes":
    case "bytesPerSecond":
      return { type: "bytes", unit: "B", perSecond: name === "bytesPerSecond" };
    case "kilobytes":
    case "kilobytesPerSecond":
      return { type: "bytes", unit: "KB", perSecond: name === "kilobytesPerSecond" };
    case "megabytes":
    case "megabytesPerSecond":
      return { type: "bytes", unit: "MB", perSecond: name === "megabytesPerSecond" };
    case "gigabytes":
    case "gigabytesPerSecond":
      return { type: "bytes", unit: "GB", perSecond: name === "gigabytesPerSecond" };
    default:
      return { type: "duration", unit: name };
  }
}

/** A plain number with its unit, factor and decimals. */
export type PlainFormat = Extract<NumberFormat, { type: "plain" }>;

/** What the editor remembers about the formats of the numbers, by value. */
export interface FormatMemory {
  /** The plain formats that were left. */
  readonly plain: Map<string, PlainFormat>;
  /** The formats the limits were typed for, when they count in another unit now. */
  readonly limits: Map<string, NumberFormat>;
}

/**
 * Give a number another format. The unit, the factor and the decimals are there again when it goes back to a plain one.
 * @param format the format now
 * @param name the picked entry of the dropdown
 * @param kept the plain formats that were left, by value; the one of now is added
 * @param key tells the values apart
 * @returns the new format
 */
export function switchFormat(
  format: NumberFormat,
  name: FormatName,
  kept: Map<string, PlainFormat>,
  key: string,
): NumberFormat {
  if (format.type === "plain") kept.set(key, format);
  return (name === "plain" ? kept.get(key) : undefined) ?? formatOf(name);
}

/**
 * Whether a typed number may be meant with a separator of thousands, such as "1.000", which is read as 1.
 * @param text the text
 * @returns how it is read and what may be meant, null when it is clear
 */
export function thousandsIn(text: string): { readonly read: number; readonly thousands: number } | null {
  const typed = text.trim();
  if (!/^[+-]?[1-9]\d{0,2}[.,]\d{3}$/.test(typed)) return null;
  return { read: Number(typed.replace(",", ".")), thousands: Number(typed.replace(/[.,]/, "")) };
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

/**
 * The unit in which the limits of a number are typed, when the number itself does not tell it.
 * @param format how the number is written
 * @returns the unit; empty for a plain number, whose limits are in its own unit
 */
export function limitUnit(format: NumberFormat): string {
  if (format.type === "plain") return "";
  if (format.type === "duration") return "s";
  return format.perSecond ? `${format.unit}/s` : format.unit;
}

/**
 * Whether a number has limits that can be seen: those of a warning, and the ends of its bar or axis.
 * @param display the display
 * @returns true when at least one is typed
 */
function hasLimits(display: NumberDisplay): boolean {
  const { show, min, max, alert } = display;
  const ends = show === "figure" ? [] : [min, max];
  return [alert.warn, alert.critical, ...ends].some((limit) => limit !== null);
}

/**
 * Remember that the limits of a number were typed for another format: they keep their numbers when it is changed.
 * @param display the display before the change
 * @param next the new format
 * @param typedFor the formats the limits were typed for, by value; only of those that count in another unit now
 * @param key tells the values apart
 */
export function noteLimits(
  display: NumberDisplay,
  next: NumberFormat,
  typedFor: Map<string, NumberFormat>,
  key: string,
): void {
  const from = typedFor.get(key) ?? display.format;
  const isSame = limitUnit(from) === limitUnit(next) && scaled(1, from) === scaled(1, next);
  if (isSame || !hasLimits(display)) typedFor.delete(key);
  else typedFor.set(key, from);
}
