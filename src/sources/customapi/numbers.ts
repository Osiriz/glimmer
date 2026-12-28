/** How the Custom API card writes numbers, and the ends of its bars and graphs. Without zod, because the card page bundles it. */

import { clampPercent, PLACEHOLDER } from "../../sourcekit/format";
import type { UsageLevel } from "../../sourcekit/format";
import type { Alert, EntriesReading, NumberDisplay, NumberFormat } from "./model";

/** A number as it is written, its unit apart. */
export interface Figure {
  readonly text: string;
  readonly unit: string;
}

/** Seconds of one unit of a duration. */
const SECONDS = { ms: 0.001, s: 1, min: 60, h: 3600 } as const;
/** Bytes of one unit of an amount of data. */
const BYTES = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3 } as const;
const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB", "PB"] as const;
/** From here on a number is written in short ("12.3M"): it would not fit otherwise. */
const COMPACT_FROM = 10_000_000;
/** And from here on with an exponent. */
const EXPONENT_FROM = 1e15;

/**
 * A number in the unit of its limits: a plain one multiplied by its factor, a duration in seconds,
 * an amount of data as it is.
 * @param value the number of the answer
 * @param format how it is written
 * @returns the number
 */
export function scaled(value: number, format: NumberFormat): number {
  if (format.type === "plain") return value * format.factor;
  return format.type === "duration" ? value * SECONDS[format.unit] : value;
}

/**
 * A number with thousands separators.
 * @param value the number
 * @param decimals the decimals; null for up to two, fewer the larger the number is
 * @returns for example "2.84", "11,420" or "12.3M"
 */
function plainText(value: number, decimals: number | null): string {
  const size = Math.abs(value);
  // Adding 0 turns -0 into 0, and rounding first keeps "-0" and "-0.00" out.
  const most = decimals ?? (size >= 1000 ? 0 : size >= 100 ? 1 : 2);
  if (size >= EXPONENT_FROM) return value.toExponential(2);
  const rounded = Number(value.toFixed(most)) + 0;
  if (size >= COMPACT_FROM) {
    return rounded.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });
  }
  return rounded.toLocaleString("en-US", {
    minimumFractionDigits: decimals ?? 0,
    maximumFractionDigits: most,
  });
}

/**
 * The unit of a number of bytes.
 * @param bytes the number
 * @returns the unit and how many bytes it has
 */
function byteUnit(bytes: number): { unit: string; size: number } {
  let index = 0;
  let size = 1;
  // 1,023.6 KB would be written as "1,024 KB".
  while (index < BYTE_UNITS.length - 1 && Math.abs(bytes) / size >= 1023.5) {
    index += 1;
    size *= 1024;
  }
  return { unit: BYTE_UNITS[index] as string, size };
}

/**
 * A duration in its two largest units.
 * @param seconds the duration
 * @returns for example "5 d 3 h", "3 h 12 min", "12 min", "45 s" or "0.25 s"
 */
export function durationText(seconds: number): string {
  if (seconds < 0) return `-${durationText(-seconds)}`;
  if (seconds < 10) return `${plainText(seconds, null)} s`;
  if (seconds < 60) return `${Math.floor(seconds)} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const [large, small] =
    hours < 24
      ? [`${hours} h`, minutes % 60 === 0 ? "" : ` ${minutes % 60} min`]
      : [`${plainText(Math.floor(hours / 24), 0)} d`, hours % 24 === 0 ? "" : ` ${hours % 24} h`];
  return large + small;
}

/**
 * A number as the card writes it.
 * @param value the number in the unit of its limits ({@link scaled}), null when it is not known
 * @param format how it is written
 * @returns the text and the unit
 */
export function figureOf(value: number | null, format: NumberFormat): Figure {
  if (value === null) return { text: PLACEHOLDER, unit: "" };
  if (format.type === "duration") return { text: durationText(value), unit: "" };
  if (format.type === "plain") return { text: plainText(value, format.decimals), unit: format.unit };
  const bytes = value * BYTES[format.unit];
  const { unit, size } = byteUnit(bytes);
  const text = plainText(bytes / size, Math.abs(bytes / size) >= 100 || unit === "B" ? 0 : 1);
  return { text, unit: format.perSecond ? `${unit}/s` : unit };
}

/**
 * The level of a number.
 * @param value the number in the unit of its limits, null when it is not known
 * @param alert the limits
 * @returns the level
 */
export function levelOf(value: number | null, alert: Alert): UsageLevel {
  if (value === null) return "normal";
  const reached = (limit: number | null): boolean =>
    limit !== null && (alert.when === "above" ? value >= limit : value <= limit);
  if (reached(alert.critical)) return "critical";
  return reached(alert.warn) ? "warn" : "normal";
}

/** The axis of a graph. */
export interface Axis {
  readonly bottom: number;
  readonly top: number;
  /** The labels of the top, the middle and the bottom. */
  readonly labels: [string, string, string];
}

/**
 * The next round number: 1, 2 or 5 with zeros.
 * @param value a positive number
 * @returns the smallest round number that is not below it
 */
function roundUp(value: number): number {
  const power = 10 ** Math.floor(Math.log10(value));
  // The margin keeps 0.3 / 0.1 = 2.9999999999999996 from being taken for less than it is.
  const step = [1, 2, 5].find((factor) => value <= factor * power * (1 + 1e-9)) ?? 10;
  return step * power;
}

/**
 * The part of the label a unit adds: the axis is narrow, so only what the figure does not say.
 * @param format how the numbers are written
 * @param highest the largest number on the axis
 * @returns how much one step of the label is, and what follows it
 */
function axisUnit(format: NumberFormat, highest: number): { size: number; suffix: string } {
  if (format.type === "bytes") {
    const { unit, size } = byteUnit(highest * BYTES[format.unit]);
    return { size: size / BYTES[format.unit], suffix: unit === "B" ? "" : unit.charAt(0) };
  }
  if (format.type === "duration") {
    if (highest >= 172_800) return { size: 86_400, suffix: "d" };
    if (highest >= 7200) return { size: 3600, suffix: "h" };
    return highest >= 120 ? { size: 60, suffix: "m" } : { size: 1, suffix: "s" };
  }
  if (highest >= 1e9) return { size: 1e9, suffix: "G" };
  if (highest >= 1e6) return { size: 1e6, suffix: "M" };
  return highest >= 10_000 ? { size: 1000, suffix: "K" } : { size: 1, suffix: "" };
}

/**
 * The distance between two labels: two of them cover the range. A range of nothing (a flat line) gets a little room
 * around it.
 * @param range what has to be covered
 * @param around the number the room is measured by
 * @param size one step of the label
 * @returns a round number
 */
function stepFor(range: number, around: number, size: number): number {
  const least = range > 0 ? range / 2 : Math.max(Math.abs(around) * 0.05, size * 0.1);
  return roundUp(least / size) * size;
}

/**
 * The ends of an axis that follows the values.
 * @param values the known values
 * @param format how they are written
 * @param min the lower end the user set, null for none
 * @param max the upper end the user set, null for none
 * @returns the bottom and the top
 */
function roundEnds(
  values: readonly number[],
  format: NumberFormat,
  min: number | null,
  max: number | null,
): readonly [number, number] {
  const lowest = values.reduce((least, value) => Math.min(least, value), min ?? Infinity);
  const highest = values.reduce((most, value) => Math.max(most, value), max ?? -Infinity);
  const known = lowest <= highest;
  const from = !known || (min === null && lowest >= 0 && lowest < highest * 0.6) ? 0 : lowest;
  const to = known ? highest : 1;
  const { size } = axisUnit(format, Math.max(Math.abs(from), Math.abs(to)));
  // Two steps from the bottom to the top.
  let step = stepFor(to - from, to, size);
  // The bottom moves down to a round number, which can push the values out at the top.
  while (Math.floor(from / step + 1e-9) * step + 2 * step < to - step * 1e-9)
    step = roundUp((step / size) * 1.01) * size;
  const bottom = Math.floor(from / step + 1e-9) * step;
  return [bottom, bottom + 2 * step];
}

/**
 * The top of an axis whose bottom the user set.
 * @param values the known values
 * @param format how they are written
 * @param min the bottom
 * @returns a round number above it that the values fit under
 */
function topAbove(values: readonly number[], format: NumberFormat, min: number): number {
  const highest = values.reduce((most, value) => Math.max(most, value), min);
  const { size } = axisUnit(format, Math.max(Math.abs(min), Math.abs(highest)));
  const step = stepFor(highest - min, min, size);
  // Without a value above the bottom the axis still needs a height.
  return Math.ceil(Math.max(highest, min + step / 2) / step - 1e-9) * step;
}

/**
 * The bottom of an axis whose top the user set.
 * @param values the known values
 * @param format how they are written
 * @param max the top
 * @returns 0 when the values are not far above it, else a round number below them
 */
function bottomBelow(values: readonly number[], format: NumberFormat, max: number): number {
  const lowest = values.reduce((least, value) => Math.min(least, value), max);
  if (max > 0 && (values.length === 0 || (lowest >= 0 && lowest < max * 0.6))) return 0;
  const { size } = axisUnit(format, Math.max(Math.abs(max), Math.abs(lowest)));
  const step = stepFor(max - lowest, max, size);
  return Math.floor(Math.min(lowest, max - step / 2) / step + 1e-9) * step;
}

/**
 * The axis for the values of a graph: round labels, starting at 0 unless the values stay far above it. An end the user
 * typed is exactly the end of the axis; values beyond it are drawn at the edge.
 * @param values the known values
 * @param format how they are written
 * @param min the lower end the user set, null for none
 * @param max the upper end the user set, null for none
 * @returns the axis
 */
export function axisOf(
  values: readonly number[],
  format: NumberFormat,
  min: number | null,
  max: number | null,
): Axis {
  let bottom: number;
  let top: number;
  if (min !== null && max !== null && min < max) [bottom, top] = [min, max];
  else if (min !== null && max === null) [bottom, top] = [min, topAbove(values, format, min)];
  else if (max !== null && min === null) [bottom, top] = [bottomBelow(values, format, max), max];
  else [bottom, top] = roundEnds(values, format, min, max);
  const { size, suffix } = axisUnit(format, Math.max(Math.abs(bottom), Math.abs(top)));
  const label = (value: number): string => {
    // Written out it would be longer than the graph is wide.
    if (Math.abs(value) >= EXPONENT_FROM) return value.toExponential(1);
    const number = Number((value / size).toPrecision(4));
    return number === 0 ? "0" : `${number.toLocaleString("en-US", { maximumFractionDigits: 3 })}${suffix}`;
  };
  return { bottom, top, labels: [label(top), label((top + bottom) / 2), label(bottom)] };
}

/**
 * How full a bar is.
 * @param number the number, null when it is not known
 * @param from the number of an empty bar
 * @param to the number of a full one
 * @returns the percentage; with limits that leave nothing between them the bar is empty or full
 */
export function barFill(number: number | null, from: number, to: number): number {
  if (number === null) return 0;
  if (to <= from) return number > from ? 100 : 0;
  return Math.round(clampPercent(((number - from) / (to - from)) * 100) * 10) / 10;
}

/**
 * The lower end of the axis of bars and areas, which start at 0: from anywhere else, small differences would look large.
 * @param numbers the known numbers
 * @param display the ends the user set
 * @returns the number, null when the axis has to follow the values, because one of them is below 0
 */
export function filledFrom(
  numbers: readonly number[],
  display: Pick<NumberDisplay, "min" | "max">,
): number | null {
  const { min, max } = display;
  if (min !== null) return min;
  return numbers.some((number) => number < 0) || (max !== null && max <= 0) ? null : 0;
}

/**
 * Whether a number is a percentage.
 * @param format how it is written
 * @returns true for a plain number with the unit %
 */
export const isPercent = (format: NumberFormat): boolean =>
  format.type === "plain" && format.unit.trim() === "%";

/** What the columns of a list are scaled by. */
type Chart = NonNullable<EntriesReading["chart"]>;

/**
 * The axis of the columns of a list and how high each of them is. Only those that are shown count: the others cannot be
 * seen, and the labels of the axis tell what it goes by.
 * @param chart the numbers and the ends
 * @param shown how many of them have room
 * @returns the labels of the axis and the heights in percent
 */
export function chartScale(
  chart: Pick<Chart, "numbers" | "format" | "min" | "max">,
  shown: number,
): { readonly axis: Axis["labels"]; readonly fills: readonly number[] } {
  const { format, max } = chart;
  const numbers = chart.numbers.slice(0, shown);
  const known = numbers.filter((number) => number !== null);
  const isPart = isPercent(format) && known.every((number) => number <= 100);
  const { bottom, top, labels } = axisOf(
    known,
    format,
    filledFrom(known, chart),
    max ?? (isPart ? 100 : null),
  );
  return { axis: labels, fills: numbers.map((number) => barFill(number, bottom, top)) };
}
