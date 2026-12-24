/**
 * View model of the LibreHardwareMonitor card: every text and bar value the
 * template shows, derived from the card. Pure and DOM-free, so the template page
 * only writes strings into elements and the logic is unit-tested.
 *
 * Imports from model.ts are type-only, so the template bundle does not pull in zod.
 */

import { LHM_HISTORY_MS, LHM_HISTORY_POINTS } from "./intervals";
import { PLACEHOLDER, formatQuantity, formatPercent, formatTemp, usageLevel } from "../../sourcekit/format";
import type { UsageLevel } from "../../sourcekit/format";
import type {
  LhmCardId,
  LhmCpu,
  LhmDrive,
  LhmGpu,
  LhmHistory,
  LhmRateHistory,
  LhmNetwork,
  LhmOtherAdapter,
  LhmOtherGpu,
  LhmRam,
  LhmStatusCard,
} from "./model";

/** A usage bar: its fill width and colour level. */
export interface LhmBarView {
  /** Bar fill, 0–100. */
  readonly percent: number;
  readonly level: UsageLevel;
}

/** A second, thinner bar of a card (the video memory, the virtual memory). */
export interface LhmSubBarView {
  /** For example "VRAM". */
  readonly labelText: string;
  /** For example "5.2 / 16 GB". */
  readonly valueText: string;
  readonly bar: LhmBarView;
}

/** The labels of one axis of the graph: the top, the middle and the bottom, for example "100", "50" and "0". */
export type LhmAxisLabels = readonly [string, string, string];

/**
 * The graph of a card: SVG path data of its two lines in the coordinates of LHM_GRAPH_VIEWBOX (x one step
 * per poll, the newest at the right edge; y 0 at the top for the top of the axis, 100 at the bottom) and the
 * texts around it. The first line and its axis (left) have the main colour, the second line and its axis
 * (right) the secondary colour. An empty path draws nothing.
 */
export interface LhmGraphView {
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
  readonly primaryAxis: LhmAxisLabels;
  /** The right axis. */
  readonly secondaryAxis: LhmAxisLabels;
  /** For example "2.5 min". */
  readonly spanText: string;
}

/** The x range of the graph: one step between two polls. */
const GRAPH_WIDTH = LHM_HISTORY_POINTS - 1;
/** The view box of the graph; a little room above and below so the 0 % and 100 % lines are not cut. */
export const LHM_GRAPH_VIEWBOX = `0 -3 ${GRAPH_WIDTH} 106`;
/** The fine grid lines at 25 and 75 % (drawn fainter than the middle line). */
export const LHM_GRAPH_GRID = [25, 75].map((y) => `M0 ${y}H${GRAPH_WIDTH}`).join("");
/** The middle line at 50 %. */
export const LHM_GRAPH_MIDLINE = `M0 50H${GRAPH_WIDTH}`;

/** One small figure with its caption, for example "Power" and "68 W". */
export interface LhmStatView {
  readonly labelText: string;
  readonly valueText: string;
  /** A figure that only a card with much room shows (the GPU's Hot Spot, VRAM Temp and FPS). */
  readonly extra?: true;
}

/**
 * One of the CPU, GPU, RAM and Network cards. The first block (title to bar) is always shown; the
 * template shows the extras below it (sub bar, threads, stats, others) as the card gets taller.
 */
export interface LhmMeterView {
  /** For example "CPU · 8 Cores". */
  readonly titleText: string;
  /** Temperature in the card header ("" when the source has none at all). */
  readonly tempText: string;
  /** Big percentage ("—" when unknown). */
  readonly percentText: string;
  /** For example "4.85 GHz · 68 W". */
  readonly detailText: string;
  readonly bar: LhmBarView;
  /** A second bar (GPU: video memory, RAM: virtual memory), null when unknown. */
  readonly sub: LhmSubBarView | null;
  /** Small figures, only the known ones. */
  readonly stats: readonly LhmStatView[];
  /** CPU: the load of every thread in percent. */
  readonly threads: readonly number[];
  /** GPU: the other GPUs, Network: the other adapters. */
  readonly others: readonly LhmRowView[];
  /** CPU, GPU, RAM and Network with a history: the graph, else null (the page draws it where it fits). */
  readonly graph: LhmGraphView | null;
}

/** One row of a list: a drive, a GPU or a network adapter besides the main one. */
export interface LhmRowView {
  readonly nameText: string;
  /** For example "39°C" ("" when there is none). */
  readonly tempText: string;
  /** For example "64% · 640/1000 GB". */
  readonly detailText: string;
  readonly bar: LhmBarView;
}

/** What the whole status card shows. */
export interface LhmStatusView {
  /** Badge state: fresh data or the last good numbers. */
  readonly badge: "live" | "stale";
  readonly badgeText: string;
  /** The cards on the screen, in display order. */
  readonly layout: readonly LhmCardId[];
  readonly cpu: LhmMeterView;
  readonly gpu: LhmMeterView;
  readonly ram: LhmMeterView;
  readonly network: LhmMeterView;
  /** For example "2 Drives". */
  readonly drivesCountText: string;
  /** Every drive; the template hides the ones that do not fit. */
  readonly drives: readonly LhmRowView[];
}

const SEPARATOR = " · ";

/** The extras of a card without data. */
const NO_EXTRAS = { sub: null, stats: [], threads: [], others: [], graph: null } as const;

/**
 * A bar for a known or unknown usage. Load bars (CPU, GPU) never warn: full load is normal.
 * @param percent the usage, null when unknown (empty bar)
 * @param warns whether a high value is a warning (memory, drives)
 * @returns the bar values
 */
function bar(percent: number | null, warns: boolean): LhmBarView {
  const value = percent === null ? 0 : Math.min(100, Math.max(0, percent));
  return { percent: value, level: warns ? usageLevel(value) : "normal" };
}

/**
 * Join the known parts of a detail line.
 * @param parts the parts, null for unknown ones
 * @returns the joined text, or the placeholder when nothing is known
 */
function details(parts: readonly (string | null)[]): string {
  const known = parts.filter((part): part is string => part !== null);
  return known.length === 0 ? PLACEHOLDER : known.join(SEPARATOR);
}

/**
 * A number with at most one decimal and no trailing ".0".
 * @param value the number
 * @returns for example "18.5" or "64"
 */
function oneDecimal(value: number): string {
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
function percentText(value: number | null): string {
  return value === null ? PLACEHOLDER : formatPercent(value);
}

/**
 * A clock speed.
 * @param mhz the clock in MHz
 * @returns for example "4.85 GHz", or "600 MHz" below 1 GHz
 */
function formatClock(mhz: number): string {
  return mhz >= 1000 ? `${(mhz / 1000).toFixed(2)} GHz` : `${mhz} MHz`;
}

/**
 * The known figures of a card.
 * @param entries caption and value, the value null when unknown
 * @returns only the known ones
 */
function stats(entries: readonly (readonly [string, string | null])[]): LhmStatView[] {
  return entries.flatMap(([labelText, valueText]) => (valueText === null ? [] : [{ labelText, valueText }]));
}

/**
 * The figures that only a card with much room shows.
 * @param entries caption and value, the value null when unknown
 * @returns only the known ones, marked as extra
 */
function extraStats(entries: readonly (readonly [string, string | null])[]): LhmStatView[] {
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
function subBar(
  labelText: string,
  used: number | null,
  total: number | null,
  percent: number | null,
): LhmSubBarView | null {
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
function formatTraffic(gb: number): string {
  return gb >= 1000 ? `${oneDecimal(gb / 1024)} TB` : `${gb >= 100 ? Math.round(gb) : oneDecimal(gb)} GB`;
}

/**
 * Both transfer directions on one line.
 * @param down the download speed in bytes per second, null when unknown
 * @param up the upload speed in bytes per second, null when unknown
 * @returns for example "↓12.7 MB/s ↑0 KB/s" (kept short: the line sits next to the big percentage), or the placeholder
 */
function rateLine(down: number | null, up: number | null): string {
  const known = [
    down === null ? null : `↓${formatRate(down)}`,
    up === null ? null : `↑${formatRate(up)}`,
  ].filter((part): part is string => part !== null);
  return known.length === 0 ? PLACEHOLDER : known.join(" ");
}

/** A point of the graph: x and y in the coordinates of LHM_GRAPH_VIEWBOX. */
type GraphPoint = readonly [number, number];
/** Consecutive known points (never empty). */
type GraphRun = [GraphPoint, ...GraphPoint[]];

/**
 * The runs of known values of a series, in graph coordinates.
 * @param values the values, oldest first, null where unknown
 * @returns every run of consecutive known values
 */
function graphRuns(values: readonly (number | null)[]): GraphRun[] {
  // The newest point sits at the right edge; a short history fills from the right.
  const offset = LHM_HISTORY_POINTS - values.length;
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
const PERCENT_AXIS: LhmAxisLabels = ["100", "50", "0"];

/** The text of the time span the graph covers. */
const SPAN_TEXT = `${oneDecimal(LHM_HISTORY_MS / 60_000)} min`;

/**
 * The graph of a card with a load (or memory in use) and a temperature.
 * @param history the points of the card, null when the card draws no graph
 * @param primaryLabel the key of the first line in the legend
 * @returns the graph, or null
 */
export function graphView(history: LhmHistory | null, primaryLabel = "Load"): LhmGraphView | null {
  if (history === null) return null;
  return {
    primaryPath: graphRuns(history.load).map(linePath).join(""),
    secondaryPath: graphRuns(history.temp).map(linePath).join(""),
    hasSecondary: history.temp.some((value) => value !== null),
    primaryLabel,
    secondaryLabel: "Temp",
    primaryAxis: PERCENT_AXIS,
    secondaryAxis: PERCENT_AXIS,
    spanText: SPAN_TEXT,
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

/** For a speed beyond 800M: the card schema caps a speed at 1e9 B/s, so this axis always holds the line. */
const LARGEST_RATE_TOP: RateTop = [2, "G"];

/**
 * One line of the rate graph with its own axis: the smallest top that holds the highest speed of the
 * history (at least the first one, so an idle line stays near the bottom).
 * @param rates the speeds in bytes per second, oldest first, null where unknown
 * @returns the line as percent of the axis, and the labels of the axis
 */
function rateSeries(rates: readonly (number | null)[]): { path: string; axis: LhmAxisLabels } {
  const peak = Math.max(0, ...rates.map((rate) => rate ?? 0));
  const [top, unit] = RATE_TOPS.find(([n, u]) => n * RATE_UNITS[u] >= peak) ?? LARGEST_RATE_TOP;
  const scale = top * RATE_UNITS[unit];
  return {
    path: graphRuns(rates.map((rate) => (rate === null ? null : (rate / scale) * 100)))
      .map(linePath)
      .join(""),
    axis: [`${top}${unit}`, `${top / 2}${unit}`, "0"],
  };
}

/**
 * The graph of the network card: download and upload speed, each on its own axis.
 * @param history the points of the card, null when the card draws no graph
 * @returns the graph, or null
 */
export function rateGraphView(history: LhmRateHistory | null): LhmGraphView | null {
  if (history === null) return null;
  const down = rateSeries(history.down);
  const up = rateSeries(history.up);
  return {
    primaryPath: down.path,
    secondaryPath: up.path,
    hasSecondary: history.up.some((rate) => rate !== null),
    primaryLabel: "Down",
    secondaryLabel: "Up",
    primaryAxis: down.axis,
    secondaryAxis: up.axis,
    spanText: SPAN_TEXT,
  };
}

/**
 * The CPU card.
 * @param cpu the CPU values, null without a CPU node
 * @param history the load history when the card draws a graph
 * @returns the card texts
 */
function cpuView(cpu: LhmCpu | null, history: LhmHistory | null): LhmMeterView {
  if (cpu === null) {
    return {
      titleText: "CPU",
      tempText: PLACEHOLDER,
      percentText: PLACEHOLDER,
      detailText: PLACEHOLDER,
      bar: bar(null, false),
      ...NO_EXTRAS,
    };
  }
  return {
    titleText: cpu.cores === null ? "CPU" : `CPU${SEPARATOR}${formatQuantity(cpu.cores, "Core", "Cores")}`,
    tempText: formatTemp(cpu.tempC),
    percentText: percentText(cpu.percent),
    detailText: details([
      cpu.clockMhz === null ? null : `${(cpu.clockMhz / 1000).toFixed(2)} GHz`,
      cpu.powerW === null ? null : `${cpu.powerW} W`,
    ]),
    bar: bar(cpu.percent, false),
    sub: null,
    stats: stats([
      ["Clock", cpu.clockMhz === null ? null : formatClock(cpu.clockMhz)],
      ["Peak", cpu.clockMaxMhz === null ? null : formatClock(cpu.clockMaxMhz)],
      ["Power", cpu.powerW === null ? null : `${cpu.powerW} W`],
    ]),
    threads: cpu.threads,
    others: [],
    graph: graphView(history),
  };
}

/**
 * One row for a GPU besides the main one.
 * @param gpu the GPU values
 * @returns the row texts
 */
function otherGpuView(gpu: LhmOtherGpu): LhmRowView {
  return {
    nameText: gpu.name,
    tempText: gpu.tempC === null ? "" : formatTemp(gpu.tempC),
    detailText: details([gpu.percent === null ? null : formatPercent(gpu.percent)]),
    bar: bar(gpu.percent, false),
  };
}

/**
 * The GPU card.
 * @param gpu the main GPU, null without one
 * @param history the load history when the card draws a graph
 * @returns the card texts
 */
function gpuView(gpu: LhmGpu | null, history: LhmHistory | null): LhmMeterView {
  if (gpu === null) {
    return {
      titleText: "GPU",
      tempText: PLACEHOLDER,
      percentText: PLACEHOLDER,
      detailText: PLACEHOLDER,
      bar: bar(null, false),
      ...NO_EXTRAS,
    };
  }
  const memory =
    gpu.memUsedMb !== null && gpu.memTotalMb !== null
      ? `${formatGbPair(gpu.memUsedMb / 1024, gpu.memTotalMb / 1024, " / ")} VRAM`
      : null;
  return {
    titleText: `GPU${SEPARATOR}${gpu.name}`,
    tempText: formatTemp(gpu.tempC),
    percentText: percentText(gpu.percent),
    detailText: details([memory]),
    bar: bar(gpu.percent, false),
    sub: subBar(
      "VRAM",
      gpu.memUsedMb === null ? null : gpu.memUsedMb / 1024,
      gpu.memTotalMb === null ? null : gpu.memTotalMb / 1024,
      null,
    ),
    stats: [
      ...stats([
        ["Power", gpu.powerW === null ? null : `${gpu.powerW} W`],
        ["Core", gpu.clockMhz === null ? null : formatClock(gpu.clockMhz)],
        ["Memory", gpu.memClockMhz === null ? null : formatClock(gpu.memClockMhz)],
      ]),
      // The second row of tiles, only where the card has the room.
      ...extraStats([
        ["Hot Spot", gpu.hotSpotC === null ? null : formatTemp(gpu.hotSpotC)],
        ["VRAM Temp", gpu.memTempC === null ? null : formatTemp(gpu.memTempC)],
        ["FPS", gpu.fps === null ? null : String(gpu.fps)],
      ]),
    ],
    threads: [],
    others: gpu.others.map(otherGpuView),
    graph: graphView(history),
  };
}

/**
 * The RAM card.
 * @param ram the memory values, null without a memory node
 * @param history the memory in use and the module temperature over time when the card draws a graph
 * @returns the card texts
 */
function ramView(ram: LhmRam | null, history: LhmHistory | null): LhmMeterView {
  if (ram === null) {
    return {
      titleText: "RAM",
      tempText: "",
      percentText: PLACEHOLDER,
      detailText: PLACEHOLDER,
      bar: bar(null, true),
      ...NO_EXTRAS,
    };
  }
  const size =
    ram.usedGb !== null && ram.totalGb !== null ? formatGbPair(ram.usedGb, ram.totalGb, " / ") : null;
  return {
    titleText: "RAM",
    // Most boards do not expose module temperatures: leave the header empty instead of "—".
    tempText: ram.tempC === null ? "" : formatTemp(ram.tempC),
    percentText: percentText(ram.percent),
    detailText: details([size]),
    bar: bar(ram.percent, true),
    sub: subBar("Virtual", ram.virtualUsedGb, ram.virtualTotalGb, ram.virtualPercent),
    stats: stats([
      ["Free", ram.freeGb === null ? null : `${oneDecimal(ram.freeGb)} GB`],
      ["Modules", ram.modules > 0 ? String(ram.modules) : null],
    ]),
    threads: [],
    others: [],
    graph: graphView(history, "Used"),
  };
}

/**
 * One row for a network adapter besides the main one.
 * @param adapter the adapter values
 * @returns the row texts
 */
function otherAdapterView(adapter: LhmOtherAdapter): LhmRowView {
  return {
    nameText: adapter.name,
    tempText: "",
    detailText: rateLine(adapter.downBps, adapter.upBps),
    bar: bar(adapter.percent, false),
  };
}

/**
 * The Network card.
 * @param network the main adapter, null without one
 * @param history the download and upload speed over time when the card draws a graph
 * @returns the card texts
 */
function networkView(network: LhmNetwork | null, history: LhmRateHistory | null): LhmMeterView {
  if (network === null) {
    return {
      titleText: "Network",
      tempText: "",
      percentText: PLACEHOLDER,
      detailText: PLACEHOLDER,
      bar: bar(null, false),
      ...NO_EXTRAS,
    };
  }
  const traffic =
    network.downloadedGb === null && network.uploadedGb === null
      ? null
      : formatTraffic((network.downloadedGb ?? 0) + (network.uploadedGb ?? 0));
  return {
    titleText: `Network${SEPARATOR}${network.name}`,
    tempText: "",
    percentText: percentText(network.percent),
    detailText: rateLine(network.downBps, network.upBps),
    bar: bar(network.percent, false),
    sub: null,
    stats: stats([
      ["Down", network.downBps === null ? null : formatRate(network.downBps)],
      ["Up", network.upBps === null ? null : formatRate(network.upBps)],
      ["Traffic", traffic],
    ]),
    threads: [],
    others: network.others.map(otherAdapterView),
    graph: rateGraphView(history),
  };
}

/**
 * One drive row.
 * @param drive the drive values
 * @returns the row texts
 */
function driveView(drive: LhmDrive): LhmRowView {
  const size =
    drive.usedGb !== null && drive.totalGb !== null ? formatGbPair(drive.usedGb, drive.totalGb, "/") : null;
  return {
    nameText: drive.name,
    tempText: drive.tempC === null ? "" : formatTemp(drive.tempC),
    detailText: details([drive.percent === null ? null : formatPercent(drive.percent), size]),
    bar: bar(drive.percent, true),
  };
}

/**
 * Whether a card can draw a graph: the CPU, GPU, RAM and Network card on the screen. Whether there is room
 * for it depends on the display, which only the page knows (lhmGraphFits).
 * @param layout the cards on the screen
 * @param card the card in question
 * @returns true when the card is on the screen and has a graph
 */
export function lhmGraphCard(layout: readonly LhmCardId[], card: LhmCardId): boolean {
  return card !== "drives" && layout.includes(card);
}

/** The least content height of a card, in layout pixels, for a graph beside two or more others: a plot of about 50. */
export const LHM_GRAPH_MIN_CONTENT = 136;

/**
 * Whether a card of a layout has room for its graph. With one or two cards it always has; with three or
 * four only on a display bigger than the 3.5" (that picture stays as it was) and in a card that is high enough.
 * @param cards how many cards are on the screen
 * @param zoom the factor the page is enlarged by (displayScale)
 * @param contentHeight the height of the card's content box in layout pixels
 * @returns true when the graph is to be drawn
 */
export function lhmGraphFits(cards: number, zoom: number, contentHeight: number): boolean {
  return cards <= 2 || (zoom > 1 && contentHeight >= LHM_GRAPH_MIN_CONTENT);
}

/**
 * Whether the display is large: then the graph fills its card (no limit of 30 % of the display's height,
 * which exists for the slow 3.5") and tall cards show bigger figures.
 * @param width the width of the page in device pixels
 * @param height the height of the page in device pixels
 * @returns true from a short side of 640 or a long side of 1280 pixels on
 */
export function lhmRoomyDisplay(width: number, height: number): boolean {
  return Math.min(width, height) >= 640 || Math.max(width, height) >= 1280;
}

/**
 * Build the view model of the status card.
 * @param card the card
 * @param layout the cards on the screen
 * @returns every text and bar value of the page
 */
export function buildLhmStatusView(card: LhmStatusCard, layout: readonly LhmCardId[]): LhmStatusView {
  return {
    badge: card.stale ? "stale" : "live",
    badgeText: card.stale ? "STALE" : "LIVE",
    layout,
    cpu: cpuView(card.cpu, lhmGraphCard(layout, "cpu") ? card.history.cpu : null),
    gpu: gpuView(card.gpu, lhmGraphCard(layout, "gpu") ? card.history.gpu : null),
    ram: ramView(card.ram, lhmGraphCard(layout, "ram") ? card.history.ram : null),
    network: networkView(card.network, lhmGraphCard(layout, "network") ? card.history.network : null),
    drivesCountText:
      card.drives.length === 0 ? "No drives" : formatQuantity(card.drives.length, "Drive", "Drives"),
    drives: card.drives.map(driveView),
  };
}
