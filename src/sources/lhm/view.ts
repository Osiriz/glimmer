/**
 * View model of the LibreHardwareMonitor card: every text and bar value the
 * template shows, derived from the card. Pure and DOM-free, so the template page
 * only writes strings into elements and the logic is unit-tested.
 *
 * Imports from model.ts are type-only, so the template bundle does not pull in zod.
 */

import { LHM_HISTORY_MS, LHM_HISTORY_POINTS } from "./intervals";
import { PLACEHOLDER, formatQuantity, formatPercent, formatTemp, usageLevel } from "../../sourcekit/format";
import { BASE_LONG_SIDE } from "../../shared/display/displayScale";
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
 * for it depends on the display, which only the page knows (planLhmCards).
 * @param layout the cards on the screen
 * @param card the card in question
 * @returns true when the card is on the screen and has a graph
 */
export function lhmGraphCard(layout: readonly LhmCardId[], card: LhmCardId): boolean {
  return card !== "drives" && layout.includes(card);
}

/** The sizes of the head (title, percentage, first bar) in card.css: one step for all cards on the screen. */
export type LhmStep = "s" | "m" | "l" | "xl" | "xxl";

/** What a card has and the room its content box has, in layout pixels. */
export interface LhmCardBox {
  readonly height: number;
  readonly width: number;
  /** The block below the graph: the thread strip (CPU), the second bar (GPU, RAM) or nothing. */
  readonly second: "threads" | "bar" | null;
  /** How many tiles it has, and how many of them are extras (the last ones). */
  readonly tiles: number;
  readonly extras: number;
  /** How many rows of further GPUs or adapters it has. */
  readonly others: number;
}

/** What a card shows below its head. */
export interface LhmCardPlan {
  /** The height of the graph with its legend and the gap above it, 0 without a graph. */
  readonly graphHeight: number;
  readonly second: boolean;
  /** How many tiles are shown, in how many columns and rows. */
  readonly tiles: number;
  readonly columns: number;
  readonly rows: number;
  readonly others: number;
}

/** The layout of all cards on the screen. */
export interface LhmPlan {
  readonly step: LhmStep;
  /** Whether the cards are too low for anything below the head. */
  readonly headOnly: boolean;
  readonly cards: readonly LhmCardPlan[];
}

/** The height of the head in each step (title, percentage, first bar and their gaps in card.css). */
const HEAD_HEIGHT: Readonly<Record<LhmStep, number>> = { s: 64, m: 68, l: 86, xl: 124, xxl: 250 };
/** The least heights of the blocks below the head, each with the gap above it (card.css). */
const SECOND_HEIGHT = 30;
const TILE_ROW_HEIGHT = 40;
const OTHER_HEIGHT = 46;
/** The legend of the graph with its gaps, and the least height of the plot below it. */
const LEGEND_HEIGHT = 21;
const MIN_PLOT = 46;
/** The least width of a tile with its gap: "11.50 GHz" fits. */
const TILE_WIDTH = 76;
/** The least content height of a card with a graph (with the head of step "m"). */
const MIN_GRAPH_CARD = HEAD_HEIGHT.m + LEGEND_HEIGHT + MIN_PLOT;
/** The share of the card the thread strip of the CPU takes beside a graph, when that is more than its least height. */
const STRIP_SHARE = 0.1;
/** Cards of the same height get plots of the same height when their blocks below differ by no more than this
    (a card without any block below the plot keeps the room for the plot). */
const EVEN_OUT = 48;
/** The share of the card the plot keeps before the tiles, the extra tiles and the other rows may take room. */
const PLOT_SHARE = { tiles: 0.3, extras: 0.34, others: 0.4 } as const;

/**
 * The size of the head: chosen for the lowest card on the screen, so it is the same in all of them.
 * @param height the content height of the lowest card
 * @param width the content width of the cards
 * @param graph whether the cards draw their graph (it needs the room more than big figures)
 * @returns the step
 */
function headStep(height: number, width: number, graph: boolean): LhmStep {
  if (!graph && height >= 700) return "xxl";
  if (height >= (graph ? 520 : 300) && width >= 264) return "xl";
  if (height >= (graph ? 300 : 200) && width >= 200) return "l";
  // Between them the smaller figure leaves the room for a block below it.
  const headOnly = height < HEAD_HEIGHT.s + SECOND_HEIGHT;
  return height >= (headOnly ? HEAD_HEIGHT.m : 114) ? "m" : "s";
}

/**
 * How many columns a number of tiles needs so that every row is full or nearly full.
 * @param tiles the number of tiles
 * @param width the content width of the card
 * @returns the columns, for example 3 for five tiles that do not fit in one row
 */
function tileColumns(tiles: number, width: number): number {
  const most = Math.max(1, Math.floor((width + 6) / TILE_WIDTH));
  return Math.ceil(tiles / Math.ceil(tiles / most));
}

/** The blocks of a card that fit, with the least height they need together. */
type Foot = Omit<LhmCardPlan, "graphHeight" | "rows"> & { readonly height: number };

/**
 * The blocks below the head and the graph that fit, the most important first: the second block, the tiles,
 * the extra tiles, the other GPUs or adapters.
 * @param box the card
 * @param room the height below the head (and the legend)
 * @param graph whether the plot needs its share of it
 * @param withTiles whether the card may show its tiles
 * @returns the blocks
 */
function foot(box: LhmCardBox, room: number, graph: boolean, withTiles: boolean): Foot {
  const fits = (height: number, share: number): boolean =>
    height + (graph ? Math.max(MIN_PLOT, box.height * share) : 0) <= room;
  const tilesHeight = (tiles: number): number =>
    tiles === 0 ? 0 : Math.ceil(tiles / tileColumns(tiles, box.width)) * TILE_ROW_HEIGHT;
  const strip = graph && box.second === "threads" ? box.height * STRIP_SHARE : 0;
  const secondHeight = Math.max(SECOND_HEIGHT, strip);
  const second = box.second !== null && fits(secondHeight, PLOT_SHARE.tiles);
  const base = second ? secondHeight : 0;
  let tiles = 0;
  if (withTiles && fits(base + tilesHeight(box.tiles - box.extras), PLOT_SHARE.tiles)) {
    tiles = fits(base + tilesHeight(box.tiles), PLOT_SHARE.extras) ? box.tiles : box.tiles - box.extras;
  } else if (withTiles && !graph && box.second === "bar" && base + TILE_ROW_HEIGHT <= room) {
    // A narrow card without a graph: one full row of tiles instead of a hole (the CPU has its strip there).
    tiles = Math.min(box.tiles - box.extras, Math.floor((box.width + 6) / TILE_WIDTH));
  }
  let height = base + tilesHeight(tiles);
  let others = 0;
  while (tiles === box.tiles && others < box.others && fits(height + OTHER_HEIGHT, PLOT_SHARE.others)) {
    others++;
    height += OTHER_HEIGHT;
  }
  return { second, tiles, columns: tileColumns(Math.max(1, tiles), box.width), others, height };
}

/**
 * Arrange the cards of a display larger than the 3.5" (which has fixed layouts in card.css). The head is the same
 * in all cards, so what stands side by side starts at the same height; below it every card fills its own height,
 * and cards of the same height are arranged alike.
 * @param boxes the CPU, GPU, RAM and Network cards on the screen
 * @param lowest the content height of the lowest card on the screen, the drives included
 * @param history whether the cards have a history to draw
 * @param plotLimit the most height a plot may have
 * @returns the step of the head and the blocks of every card, in the order of the boxes
 */
export function planLhmCards(
  boxes: readonly LhmCardBox[],
  lowest: number,
  history: boolean,
  plotLimit: number,
): LhmPlan {
  const width = Math.min(...boxes.map((box) => box.width));
  const step = headStep(lowest, width, history && lowest >= MIN_GRAPH_CARD);
  const hasGraph = (box: LhmCardBox): boolean => history && box.height >= MIN_GRAPH_CARD;
  const room = (box: LhmCardBox): number =>
    box.height - HEAD_HEIGHT[step] - (hasGraph(box) ? LEGEND_HEIGHT : 0);
  const sameHeight = (box: LhmCardBox, other: LhmCardBox): boolean => Math.abs(box.height - other.height) < 1;
  // Beside a graph, cards of the same height show their tiles together or not at all.
  const noTiles = boxes.filter(
    (box) => hasGraph(box) && box.tiles > 0 && foot(box, room(box), true, true).tiles === 0,
  );
  const feet = boxes.map((box) => ({
    box,
    blocks: foot(box, room(box), hasGraph(box), !noTiles.some((other) => sameHeight(box, other))),
  }));
  const cards = feet.map(({ box, blocks: { height, ...blocks } }): LhmCardPlan => {
    const even = feet
      .filter((other) => sameHeight(box, other.box))
      .map((other) => other.blocks.height)
      .filter((other) => height > 0 && other - height <= EVEN_OUT);
    const plot = hasGraph(box) ? Math.min(room(box) - Math.max(height, ...even), plotLimit) : 0;
    let { columns } = blocks;
    let rows = Math.ceil(blocks.tiles / columns);
    // The thread strip takes the free room of its card, otherwise the tiles do: in more rows when they get high.
    if (!(blocks.second && box.second === "threads")) {
      const tilesRoom = room(box) - plot - (blocks.second ? SECOND_HEIGHT : 0) - blocks.others * OTHER_HEIGHT;
      while (columns > 1 && tilesRoom / rows > box.width / columns) {
        rows++;
        columns = Math.ceil(blocks.tiles / rows);
      }
    }
    return { ...blocks, columns, rows, graphHeight: hasGraph(box) ? plot + LEGEND_HEIGHT : 0 };
  });
  return { step, headOnly: lowest < HEAD_HEIGHT.s + SECOND_HEIGHT, cards };
}

/** The rows of the drives card. */
export interface LhmDrivesPlan {
  /** How many drives are shown, in how many columns. */
  readonly shown: number;
  readonly columns: number;
  /** The factor the rows are enlarged by. */
  readonly zoom: number;
  /** The gap above every row in layout pixels. */
  readonly gap: number;
}

/** The height of a drive row in card.css and the least and the largest gap above it. */
const DRIVE_HEIGHT = 40;
const DRIVE_GAP = { least: 3, normal: 8, most: 36 } as const;
/** The least width of a column of drives. */
const DRIVE_WIDTH = 270;
/** The width a row needs per factor of its size, so the usual drive names are not cut. */
const DRIVE_NAME_WIDTH = 190;
/** How much the rows may grow: beside other cards their names stay close to the size of the card titles. */
const DRIVE_ZOOM = { beside: 1.35, alone: 2 } as const;

/**
 * Arrange the rows of the drives card on a display larger than the 3.5": as many drives as fit, in more columns only
 * when one is not enough, then larger rows and gaps, so that the last row ends at the bottom of the card.
 * @param drives the number of drives
 * @param box the content box of the card in layout pixels
 * @param step the size of the head
 * @param alone whether it is the only card on the screen
 * @returns the arrangement
 */
export function planLhmDrives(
  drives: number,
  box: Pick<LhmCardBox, "width" | "height">,
  step: LhmStep,
  alone: boolean,
): LhmDrivesPlan {
  const room = box.height - (step === "xl" || step === "xxl" ? 22 : 18);
  const most = Math.max(1, Math.floor(room / (DRIVE_HEIGHT + DRIVE_GAP.least)));
  const columns = Math.min(
    Math.max(1, Math.ceil(drives / most)),
    Math.max(1, Math.floor(box.width / DRIVE_WIDTH)),
  );
  const shown = Math.min(drives, most * columns);
  const rows = Math.max(1, Math.ceil(shown / columns));
  const largest = Math.min(
    alone ? DRIVE_ZOOM.alone : DRIVE_ZOOM.beside,
    box.width / columns / DRIVE_NAME_WIDTH,
  );
  const zoom = Math.max(1, Math.min(largest, room / rows / (DRIVE_HEIGHT + DRIVE_GAP.normal)));
  return { shown, columns, zoom, gap: Math.min(DRIVE_GAP.most, room / rows - DRIVE_HEIGHT * zoom) };
}

/**
 * Whether the display has the fixed layouts of the 3.5" (also the round 2.1" with 480x480).
 * @param width the width of the page in device pixels
 * @param height the height of the page in device pixels
 * @returns true up to a long side of 480 pixels
 */
export function lhmSmallDisplay(width: number, height: number): boolean {
  return Math.max(width, height) <= BASE_LONG_SIDE;
}

/**
 * The most height a plot may have. It changes with every poll, and the displays up to 7" have a slow serial
 * connection: there it is 30 % of the display's height (D57). A larger display has no limit, not even the serial 8.8"
 * (Rev C), whose speed nobody has measured.
 * @param width the width of the page in device pixels
 * @param height the height of the page in device pixels
 * @param zoom the factor the page is enlarged by (displayScale)
 * @returns the height in layout pixels
 */
export function lhmPlotLimit(width: number, height: number, zoom: number): number {
  const large = Math.min(width, height) >= 640 || Math.max(width, height) >= 1280;
  return large ? Infinity : (height / zoom) * 0.3;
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
