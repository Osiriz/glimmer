/**
 * What a sensor card shows (LibreHardwareMonitor, Beszel): the texts, bars, figures, rows and graphs of a card and how they
 * are written. Pure and without zod, so the card pages bundle it; `card/meterCard.ts` puts it on the page and
 * `meterPlan.ts` decides what has room.
 */

import { PLACEHOLDER, formatPercent, usageLevel } from "./format";
import type { UsageLevel } from "./format";

/** A usage bar: its fill width and colour level. */
export interface MeterBar {
  /** Bar fill, 0–100. */
  readonly percent: number;
  readonly level: UsageLevel;
}

/** A second, thinner bar of a card (the video memory, the virtual memory). */
export interface SubBarView {
  /** For example "VRAM". */
  readonly labelText: string;
  /** For example "5.2 / 16 GB". */
  readonly valueText: string;
  readonly bar: MeterBar;
}

/** The labels of one axis of the graph: the top, the middle and the bottom, for example "100", "50" and "0". */
export type AxisLabels = readonly [string, string, string];

/**
 * The graph of a card: SVG path data of its two lines in the coordinates of {@link graphFrame} (x one step
 * per poll, the newest at the right edge; y 0 at the top for the top of the axis, 100 at the bottom) and the
 * texts around it. The first line and its axis (left) have the main colour, the second line and its axis
 * (right) the secondary colour. An empty path draws nothing.
 */
export interface GraphView {
  /** The first line (load, memory in use, download), broken where a value is unknown. */
  readonly primaryPath: string;
  /** The second line (temperature, upload). */
  readonly secondaryPath: string;
  /** Whether the second line has a value at all (its key and its axis are hidden otherwise). */
  readonly hasSecondary: boolean;
  /** The key of the first line in the legend, for example "Load". */
  readonly primaryLabel: string;
  /** The key of the second line in the legend, for example "Temp". */
  readonly secondaryLabel: string;
  /** The left axis. */
  readonly primaryAxis: AxisLabels;
  /** The right axis. */
  readonly secondaryAxis: AxisLabels;
  /** For example "2.5 min". */
  readonly spanText: string;
}

/** One small figure with its caption, for example "Power" and "68 W". */
export interface StatView {
  readonly labelText: string;
  readonly valueText: string;
  /** A figure that only a card with much room shows (the GPU's Hot Spot, VRAM Temp and FPS). */
  readonly extra?: true;
}

/**
 * One of the CPU, GPU, RAM and Network cards. The first block (title to bar) is always shown; the
 * template shows the extras below it (sub bar, threads, stats, others) as the card gets taller.
 */
export interface MeterView {
  /** For example "CPU · 8 Cores". */
  readonly titleText: string;
  /** Temperature in the card header ("" when the source has none at all). */
  readonly tempText: string;
  /** Big percentage ("—" when unknown), or another figure whose unit is written small beside it. */
  readonly percentText: string;
  /** The small unit, for example "MB/s". */
  readonly unitText?: string;
  /** For example "4.85 GHz · 68 W". */
  readonly detailText: string;
  readonly bar: MeterBar;
  /** A second bar (GPU: video memory, RAM: virtual memory), null when unknown. */
  readonly sub: SubBarView | null;
  /** Small figures, only the known ones. */
  readonly stats: readonly StatView[];
  /** CPU: the load of every thread in percent. */
  readonly threads: readonly number[];
  /** GPU: the other GPUs, Network: the other adapters. */
  readonly others: readonly RowView[];
  /** CPU, GPU, RAM and Network with a history: the graph, else null (the page draws it where it fits). */
  readonly graph: GraphView | null;
}

/** One row of a list: a drive, a GPU or a network adapter besides the main one. */
export interface RowView {
  readonly nameText: string;
  /** For example "39°C" ("" when there is none). */
  readonly tempText: string;
  /** For example "64% · 640/1000 GB". */
  readonly detailText: string;
  /** What a wide row says behind the detail. */
  readonly moreText?: string;
  /** Whether something is wrong with it (a container that crashed). */
  readonly alert?: boolean;
  readonly bar: MeterBar;
}

/** A card that is a list of rows (drives, containers, ...). */
export interface ListView {
  /** What the header says beside the title, for example "2 Drives". */
  readonly countText: string;
  /** Every row; the page hides the ones that do not fit. */
  readonly rows: readonly RowView[];
}

/** The load (or memory in use) and temperature over time, oldest first, null where unknown. */
export interface LoadHistory {
  readonly load: readonly (number | null)[];
  readonly temp: readonly (number | null)[];
}

/** The download and upload speed over time in bytes per second, oldest first, null where unknown. */
export interface RateHistory {
  readonly down: readonly (number | null)[];
  readonly up: readonly (number | null)[];
}

/** How far back a graph reaches. */
export interface GraphSpan {
  /** The points of a full history. */
  readonly points: number;
  /** The text beside the legend, for example "2.5 min". */
  readonly text: string;
}

/**
 * The box a graph is drawn in and its grid.
 * @param points the points of a full history
 * @returns the view box (a little room above and below, so the lines at 0 and 100 % are not cut), the fine lines at 25 and
 *   75 % and the middle line
 */
export function graphFrame(points: number): {
  readonly viewBox: string;
  readonly grid: string;
  readonly midline: string;
} {
  const width = points - 1;
  return {
    viewBox: `0 -3 ${width} 106`,
    grid: [25, 75].map((y) => `M0 ${y}H${width}`).join(""),
    midline: `M0 50H${width}`,
  };
}

export const SEPARATOR = " · ";

/** The extras of a card without data. */
export const NO_EXTRAS = { sub: null, stats: [], threads: [], others: [], graph: null } as const;

/**
 * A bar for a known or unknown usage. Load bars (CPU, GPU) never warn: full load is normal.
 * @param percent the usage, null when unknown (empty bar)
 * @param warns whether a high value is a warning (memory, drives)
 * @returns the bar values
 */
export function bar(percent: number | null, warns: boolean): MeterBar {
  const value = percent === null ? 0 : Math.min(100, Math.max(0, percent));
  return { percent: value, level: warns ? usageLevel(value) : "normal" };
}

/**
 * Join the known parts of a detail line.
 * @param parts the parts, null for unknown ones
 * @returns the joined text, or the placeholder when nothing is known
 */
export function details(parts: readonly (string | null)[]): string {
  const known = parts.filter((part): part is string => part !== null);
  return known.length === 0 ? PLACEHOLDER : known.join(SEPARATOR);
}

/**
 * A number with at most one decimal and no trailing ".0".
 * @param value the number
 * @returns for example "18.5" or "64"
 */
export function oneDecimal(value: number): string {
  return String(Math.round(value * 10) / 10);
}

/**
 * Used and total size in GB, compact: totals from 10 GB on are whole numbers.
 * @param used the used size in GB
 * @param total the total size in GB
 * @param separator what goes between the two numbers
 * @returns for example "18.5 / 63 GB", "640/1000 GB" or "9.1/12 TB" (from 10 000 GB)
 */
export function formatGbPair(used: number, total: number, separator: string): string {
  const tera = total >= 10_000;
  const scale = tera ? 1024 : 1;
  const unit = tera ? "TB" : "GB";
  const usedValue = used / scale;
  const totalValue = total / scale;
  const totalText = totalValue >= 10 ? String(Math.round(totalValue)) : oneDecimal(totalValue);
  const usedText = usedValue >= 100 ? String(Math.round(usedValue)) : oneDecimal(usedValue);
  return `${usedText}${separator}${totalText} ${unit}`;
}

/**
 * A percentage text.
 * @param value the percentage, null when unknown
 * @returns for example "42%", or the placeholder
 */
export function percentText(value: number | null): string {
  return value === null ? PLACEHOLDER : formatPercent(value);
}

/**
 * A clock speed.
 * @param mhz the clock in MHz
 * @returns for example "4.85 GHz", or "600 MHz" below 1 GHz
 */
export function formatHertz(mhz: number): string {
  return mhz >= 1000 ? `${(mhz / 1000).toFixed(2)} GHz` : `${mhz} MHz`;
}

/**
 * The known figures of a card.
 * @param entries caption and value, the value null when unknown
 * @returns only the known ones
 */
export function stats(entries: readonly (readonly [string, string | null])[]): StatView[] {
  return entries.flatMap(([labelText, valueText]) => (valueText === null ? [] : [{ labelText, valueText }]));
}

/**
 * The figures that only a card with much room shows.
 * @param entries caption and value, the value null when unknown
 * @returns only the known ones, marked as extra
 */
export function extraStats(entries: readonly (readonly [string, string | null])[]): StatView[] {
  return stats(entries).map((stat) => ({ ...stat, extra: true }));
}

/**
 * The second bar of a card.
 * @param labelText the caption
 * @param used the used amount in GB
 * @param total the total amount in GB
 * @param percent the usage in percent (null: calculated from the amounts)
 * @returns the bar, or null when the amounts are unknown
 */
export function subBar(
  labelText: string,
  used: number | null,
  total: number | null,
  percent: number | null,
): SubBarView | null {
  if (used === null || total === null) return null;
  return {
    labelText,
    valueText: formatGbPair(used, total, " / "),
    bar: bar(percent ?? (total > 0 ? Math.round((used / total) * 100) : null), true),
  };
}

/**
 * A transfer speed.
 * @param bytesPerSecond the speed in bytes per second
 * @returns for example "0 KB/s", "12.7 MB/s" or "1.2 GB/s" (1 KB = 1024 B, like LibreHardwareMonitor)
 */
export function formatRate(bytesPerSecond: number): string {
  const kilo = bytesPerSecond / 1024;
  if (kilo < 1000) return `${Math.round(kilo)} KB/s`;
  const mega = kilo / 1024;
  if (mega < 1000) return `${mega >= 100 ? Math.round(mega) : oneDecimal(mega)} MB/s`;
  return `${oneDecimal(mega / 1024)} GB/s`;
}

/**
 * A data amount in GB.
 * @param gb the amount in GB
 * @returns for example "18.5 GB", or "1.2 TB" from 1000 GB
 */
export function formatTraffic(gb: number): string {
  return gb >= 1000 ? `${oneDecimal(gb / 1024)} TB` : `${gb >= 100 ? Math.round(gb) : oneDecimal(gb)} GB`;
}

/**
 * Both transfer directions on one line.
 * @param down the download speed in bytes per second, null when unknown
 * @param up the upload speed in bytes per second, null when unknown
 * @returns for example "↓12.7 MB/s ↑0 KB/s" (kept short: the line sits next to the big percentage), or the placeholder
 */
export function rateLine(down: number | null, up: number | null): string {
  const known = [
    down === null ? null : `↓${formatRate(down)}`,
    up === null ? null : `↑${formatRate(up)}`,
  ].filter((part): part is string => part !== null);
  return known.length === 0 ? PLACEHOLDER : known.join(" ");
}

/** A point of the graph: x and y in the coordinates of {@link graphFrame}. */
type GraphPoint = readonly [number, number];
/** Consecutive known points (never empty). */
type GraphRun = [GraphPoint, ...GraphPoint[]];

/**
 * The runs of known values of a series, in graph coordinates.
 * @param values the values, oldest first, null where unknown
 * @param points the points of a full history
 * @returns every run of consecutive known values
 */
function graphRuns(values: readonly (number | null)[], points: number): GraphRun[] {
  // The newest point sits at the right edge; a short history fills from the right.
  const offset = points - values.length;
  const runs: GraphRun[] = [];
  let run: GraphRun | null = null;
  values.forEach((value, index) => {
    if (value === null) {
      run = null;
      return;
    }
    // Rounded to a tenth of a percent (under a sixth of a pixel): a rate gives arbitrary decimals otherwise.
    const y = Math.round((100 - Math.min(100, Math.max(0, value))) * 10) / 10;
    const point: GraphPoint = [offset + index, y];
    if (run === null) {
      run = [point];
      runs.push(run);
    } else {
      run.push(point);
    }
  });
  return runs;
}

/**
 * Path data of a line through points.
 * @param points the points
 * @returns for example "M10 50L11 48"
 */
function linePath(points: readonly GraphPoint[]): string {
  return points.map(([x, y], index) => `${index === 0 ? "M" : "L"}${x} ${y}`).join("");
}

/** The axis of a graph in percent or °C: both lines run from 0 to 100. */
const PERCENT_AXIS: AxisLabels = ["100", "50", "0"];

/**
 * The graph of a card with a load (or memory in use) and a temperature.
 * @param history the points of the card, null when the card draws no graph
 * @param span how far back the graph reaches
 * @param primaryLabel the key of the first line in the legend
 * @returns the graph, or null
 */
export function graphView(
  history: LoadHistory | null,
  span: GraphSpan,
  primaryLabel = "Load",
): GraphView | null {
  if (history === null) return null;
  return {
    primaryPath: graphRuns(history.load, span.points).map(linePath).join(""),
    secondaryPath: graphRuns(history.temp, span.points).map(linePath).join(""),
    hasSecondary: history.temp.some((value) => value !== null),
    primaryLabel,
    secondaryLabel: "Temp",
    primaryAxis: PERCENT_AXIS,
    secondaryAxis: PERCENT_AXIS,
    spanText: span.text,
  };
}

/** The units of the axis of the rate graph (1 K = 1024 B, like formatRate). */
const RATE_UNITS = { K: 1024, M: 1024 ** 2, G: 1024 ** 3 } as const;

/** The top of the axis of the rate graph: a number of a unit. */
type RateTop = readonly [number, keyof typeof RATE_UNITS];

/**
 * The tops the axis of the rate graph can have, smallest first. Each is an even number of its unit, so the
 * middle of the axis is a whole number too, and none has more than three digits (the labels stay short).
 */
const RATE_TOPS: readonly RateTop[] = [
  [100, "K"],
  [200, "K"],
  [400, "K"],
  [800, "K"],
  [2, "M"],
  [4, "M"],
  [10, "M"],
  [20, "M"],
  [40, "M"],
  [100, "M"],
  [200, "M"],
  [400, "M"],
  [800, "M"],
];

/** For a speed beyond 800M: a faster line is cut at the top. */
const LARGEST_RATE_TOP: RateTop = [2, "G"];

/**
 * One line of the rate graph with its own axis: the smallest top that holds the highest speed of the
 * history (at least the first one, so an idle line stays near the bottom).
 * @param rates the speeds in bytes per second, oldest first, null where unknown
 * @param points the points of a full history
 * @returns the line as percent of the axis, and the labels of the axis
 */
function rateSeries(rates: readonly (number | null)[], points: number): { path: string; axis: AxisLabels } {
  const peak = Math.max(0, ...rates.map((rate) => rate ?? 0));
  const [top, unit] = RATE_TOPS.find(([n, u]) => n * RATE_UNITS[u] >= peak) ?? LARGEST_RATE_TOP;
  const scale = top * RATE_UNITS[unit];
  return {
    path: graphRuns(
      rates.map((rate) => (rate === null ? null : (rate / scale) * 100)),
      points,
    )
      .map(linePath)
      .join(""),
    axis: [`${top}${unit}`, `${top / 2}${unit}`, "0"],
  };
}

/**
 * The graph of the network card: download and upload speed, each on its own axis.
 * @param history the points of the card, null when the card draws no graph
 * @param span how far back the graph reaches
 * @returns the graph, or null
 */
export function rateGraphView(history: RateHistory | null, span: GraphSpan): GraphView | null {
  if (history === null) return null;
  const down = rateSeries(history.down, span.points);
  const up = rateSeries(history.up, span.points);
  return {
    primaryPath: down.path,
    secondaryPath: up.path,
    hasSecondary: history.up.some((rate) => rate !== null),
    primaryLabel: "Down",
    secondaryLabel: "Up",
    primaryAxis: down.axis,
    secondaryAxis: up.axis,
    spanText: span.text,
  };
}
