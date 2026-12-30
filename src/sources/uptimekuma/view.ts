/**
 * What the Uptime Kuma card writes and how it divides the display. Without zod, because the card page bundles this file.
 */

import { PLACEHOLDER, clampPercent } from "../../sourcekit/format";
import { ringPieces } from "../../sourcekit/roundShapes";
import type { RoundStroke } from "../../sourcekit/roundShapes";
import type { Check, Monitor, MonitorState, UptimekumaStatus } from "./model";

/** The colour of a dot, a bar or a cell; `normal` is the accent. */
export type Tone = "normal" | "warn" | "critical" | "neutral";

/** The states other than `up`, the most serious first, with their name on the card. */
const NOT_UP = [
  { state: "down", badge: "DOWN", note: "down", title: "Down", tone: "critical" },
  { state: "pending", badge: "PENDING", note: "pending", title: "Pending", tone: "warn" },
  { state: "unknown", badge: "UNKNOWN", note: "unknown", title: "No check", tone: "warn" },
  { state: "maintenance", badge: "MAINTENANCE", note: "not up", title: "Maintenance", tone: "neutral" },
] as const satisfies readonly {
  state: Exclude<MonitorState, "up">;
  badge: string;
  /** In the first tile, which is narrow. */
  note: string;
  title: string;
  tone: Tone;
}[];
const NOT_UP_BY_STATE = {
  down: NOT_UP[0],
  pending: NOT_UP[1],
  unknown: NOT_UP[2],
  maintenance: NOT_UP[3],
} satisfies Record<Exclude<MonitorState, "up">, (typeof NOT_UP)[number]>;
const ROUND_STATE_COLORS: Record<MonitorState, string> = {
  up: "var(--accent)",
  maintenance: "var(--on-surface)",
  unknown: "var(--on-surface)",
  pending: "var(--warn)",
  down: "var(--critical)",
};

/** Shown for a monitor in an unknown state without a check that could say since when. */
const NO_DATA = "No data";
/** Below these shares of a day, in percent, the uptime is drawn as a warning or as a failure. */
const UPTIME_WARN = 99;
const UPTIME_CRITICAL = 90;
/** The least height of a check with a response time, in percent, so that a fast one is still seen. */
const MIN_FILL = 5;
/** The height of the checks of a monitor that measures no response time. */
const EVEN_FILL = 60;

/** The pill in the header. */
export interface BadgeView {
  readonly text: string;
  readonly tone: Tone;
}

/** One of the measurements. */
export interface TileView {
  readonly label: string;
  readonly figure: string;
  /** What the figure leaves open: what is not up, the lowest and the highest value. */
  readonly note: string;
  /** The length of the bar in percent. */
  readonly fill: number;
  readonly tone: Tone;
}

/** The texts of a monitor. */
export interface MonitorView {
  readonly name: string;
  readonly state: MonitorState;
  readonly tone: Tone;
  /** The uptime, or the state of a monitor that is not up. */
  readonly main: string;
  /** The response time, or how long the state has lasted; empty when there is none. */
  readonly side: string;
}

/** Everything the page writes, apart from the checks. */
export interface StatusView {
  readonly badge: BadgeView;
  readonly tiles: readonly TileView[];
  readonly monitors: readonly MonitorView[];
}

/** One monitor that is not up in the round view. */
export interface RoundMonitorLine {
  readonly kind: "monitor" | "more" | "stale";
  readonly name: string;
  readonly state: string;
  readonly tone: Tone;
}

/** Everything shown by the compact round view. */
export interface RoundStatusView {
  readonly up: number;
  readonly total: number;
  readonly allUp: boolean;
  readonly caption: string;
  readonly captionTone: Tone;
  readonly uptime: string;
  readonly uptimeTone: Tone;
  readonly stale: boolean;
  readonly lines: readonly RoundMonitorLine[];
  readonly more: number;
  readonly overflow: boolean;
  readonly strokes: readonly RoundStroke[];
}

/**
 * A length of time in one short unit.
 * @param minutes whole minutes
 * @returns for example "14 min", "3 h" or "2 d"
 */
export function formatDuration(minutes: number): string {
  if (minutes < 1) return "< 1 min";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} h` : `${Math.floor(hours / 24)} d`;
}

/**
 * A response time in at most six characters.
 * @param ms the time in whole ms
 * @returns for example "23 ms", "1.2 s" or "48 s"
 */
export function formatPing(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  return ms < 9950 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 1000)} s`;
}

/**
 * A share of the day a monitor was up. It says 100 % only when nothing is missing.
 * @param percent the share in percent, with two decimals
 * @returns for example "99.82%" or "100%"
 */
export function formatUptime(percent: number): string {
  return percent >= 100 ? "100%" : `${percent.toFixed(2)}%`;
}

/**
 * How long a state has lasted.
 * @param monitor the monitor
 * @returns for example "14 min" or, as a lower limit, "> 3 h"; empty when it is not known
 */
function sinceText(monitor: Monitor): string {
  const { sinceMinutes, sinceAtLeast } = monitor;
  if (sinceMinutes === null) return "";
  if (!sinceAtLeast) return formatDuration(sinceMinutes);
  return sinceMinutes === 0 ? "" : `> ${formatDuration(sinceMinutes)}`;
}

/**
 * The texts of a monitor.
 * @param monitor the monitor
 * @param measured whether any monitor of the card has a response time
 * @returns the texts
 */
function monitorView(monitor: Monitor, measured: boolean): MonitorView {
  const { name, state } = monitor;
  const problem = NOT_UP.find((entry) => entry.state === state);
  if (problem === undefined) {
    const ping = monitor.pingMs === null ? PLACEHOLDER : formatPing(monitor.pingMs);
    return {
      name,
      state,
      tone: "normal",
      main: monitor.uptime === null ? PLACEHOLDER : formatUptime(monitor.uptime),
      side: measured ? ping : "",
    };
  }
  const unchecked = state === "unknown" && monitor.sinceMinutes === null;
  const main = unchecked ? NO_DATA : problem.title;
  return { name, state, tone: problem.tone, main, side: sinceText(monitor) };
}

/**
 * The colour of the uptime tile.
 * @param uptime the mean uptime in percent, null when it is not known
 * @returns the colour
 */
function uptimeTone(uptime: number | null): Tone {
  if (uptime === null || uptime >= UPTIME_WARN) return "normal";
  return uptime < UPTIME_CRITICAL ? "critical" : "warn";
}

/**
 * The three measurements.
 * @param status the monitors
 * @param total the number of all monitors
 * @returns up, uptime and response
 */
function tileViews(status: UptimekumaStatus, total: number): TileView[] {
  const { counts, uptime, lowestUptime, pingMs, slowestPingMs } = status;
  const worst = NOT_UP.find(({ state }) => counts[state] > 0);
  return [
    {
      label: "Monitors up",
      figure: `${counts.up}/${total}`,
      note: worst === undefined ? "all up" : `${counts[worst.state]} ${worst.note}`,
      fill: clampPercent((100 * counts.up) / total),
      // Maintenance is planned.
      tone: worst === undefined || worst.state === "maintenance" ? "normal" : worst.tone,
    },
    {
      label: "Uptime 24 h",
      figure: uptime === null ? PLACEHOLDER : formatUptime(uptime),
      note: lowestUptime === null ? "" : `min ${formatUptime(lowestUptime)}`,
      fill: uptime ?? 0,
      tone: uptimeTone(uptime),
    },
    {
      // The bar is the mean on a scale up to the slowest monitor, which the note names.
      label: "Response",
      figure: pingMs === null ? PLACEHOLDER : formatPing(pingMs),
      note: slowestPingMs === null ? "" : `max ${formatPing(slowestPingMs)}`,
      fill: clampPercent((100 * (pingMs ?? 0)) / Math.max(slowestPingMs ?? 0, 1)),
      tone: "normal",
    },
  ];
}

/**
 * The number of all monitors of the page, also those the card does not carry.
 * @param status the monitors
 * @returns the number
 */
function totalOf(status: UptimekumaStatus): number {
  const { counts } = status;
  return counts.up + counts.down + counts.pending + counts.maintenance + counts.unknown;
}

/**
 * What the page writes for the monitors.
 * @param status the monitors
 * @returns the texts and the lengths of the bars
 */
export function statusView(status: UptimekumaStatus): StatusView {
  const { counts, monitors } = status;
  const measured = monitors.some(({ state, pingMs }) => state === "up" && pingMs !== null);
  const worst = NOT_UP.find(({ state }) => counts[state] > 0);
  let badge: BadgeView = { text: "ALL UP", tone: "normal" };
  if (worst !== undefined) badge = { text: `${counts[worst.state]} ${worst.badge}`, tone: worst.tone };
  // An outage stays visible in the first tile and in its row.
  if (status.stale) badge = { text: "OUTDATED", tone: "warn" };
  return {
    badge,
    tiles: tileViews(status, totalOf(status)),
    monitors: monitors.map((monitor) => monitorView(monitor, measured)),
  };
}

/**
 * The live figures and problem list of the round view.
 * @param status the monitors and their counts
 * @returns the compact summary and its ring
 */
export function buildRoundStatus(status: UptimekumaStatus): RoundStatusView {
  const { counts, monitors, stale } = status;
  const total = totalOf(status);
  const states: readonly MonitorState[] = ["up", "maintenance", "unknown", "pending", "down"];
  const ringColors =
    total <= 24
      ? states.flatMap((state) => Array.from({ length: counts[state] }, () => ROUND_STATE_COLORS[state]))
      : ["var(--accent)", "var(--on-surface)", "var(--warn)", "var(--critical)"];
  const weights =
    total <= 24 ? undefined : [counts.up, counts.maintenance + counts.unknown, counts.pending, counts.down];
  const notUp = monitors.filter(
    (monitor): monitor is Monitor & { state: Exclude<MonitorState, "up"> } => monitor.state !== "up",
  );
  const notUpCount = total - counts.up;
  const allUp = total > 0 && counts.up === total;
  const overflow = notUpCount > 3;
  const shownIssues = notUp.slice(0, overflow || stale ? 2 : 3).map(({ name, state }): RoundMonitorLine => {
    const view = NOT_UP_BY_STATE[state];
    return { kind: "monitor", name, state: view?.title ?? "Unknown", tone: view?.tone ?? "neutral" };
  });
  const more = Math.max(0, notUpCount - shownIssues.length);
  const lines = [...shownIssues];
  if (!allUp && more > 0) {
    lines.push({ kind: "more", name: "", state: `+${more} more`, tone: "normal" });
  } else if (!allUp && stale) {
    lines.push({ kind: "stale", name: "", state: "STALE", tone: "warn" });
  }
  const uptime = status.uptime === null || !allUp ? "" : `${formatUptime(status.uptime)} uptime`;
  return {
    up: counts.up,
    total,
    allUp,
    caption: allUp ? "All monitors up" : "monitors up",
    captionTone: "normal",
    uptime: stale ? "STALE" : uptime,
    uptimeTone: stale ? "warn" : status.uptime === null ? "normal" : uptimeTone(status.uptime),
    stale,
    lines: allUp ? [] : lines,
    more,
    overflow,
    strokes: ringPieces(ringColors, 222, 20, weights),
  };
}

/**
 * The line below a list that has no room for every monitor.
 * @param status the monitors
 * @param shown how many of them are shown, from the first one on
 * @returns for example "+ 5 more · 2 with problems", empty when all are shown
 */
export function moreText(status: UptimekumaStatus, shown: number): string {
  const { counts, monitors } = status;
  const hidden = totalOf(status) - shown;
  if (hidden <= 0) return "";
  // Maintenance is planned.
  const seen = monitors.slice(0, shown).filter(({ state }) => state !== "up" && state !== "maintenance");
  const problems = counts.down + counts.pending + counts.unknown - seen.length;
  return `+ ${hidden} more${problems > 0 ? ` · ${problems} with problems` : ""}`;
}

/** One cell of the strip of checks. */
export interface CellView {
  /** `none`: there is no check for this cell. */
  readonly state: MonitorState | "none";
  /** The height in percent. */
  readonly fill: number;
}

/** The strip of the latest checks. */
export interface StripView {
  readonly cells: readonly CellView[];
  /** How many checks it shows. */
  readonly checks: string;
  /** The response time of the highest cell, empty when none is measured. */
  readonly peak: string;
}

/**
 * The strip of the latest checks. A cell is as high as the response time compared with the slowest check of the strip;
 * a check that did not succeed fills its cell.
 * @param checks the checks, oldest first
 * @param count the number of cells
 * @returns the cells, the latest check last
 */
export function stripView(checks: readonly Check[], count: number): StripView {
  const latest = checks.slice(-count);
  const pings = latest.flatMap(({ state, pingMs }) => (state === "up" && pingMs !== null ? [pingMs] : []));
  const slowest = Math.max(0, ...pings);
  const cells = latest.map(({ state, pingMs }): CellView => {
    if (state !== "up") return { state, fill: 100 };
    if (slowest === 0) return { state, fill: EVEN_FILL };
    return { state, fill: Math.max(MIN_FILL, Math.round((100 * (pingMs ?? 0)) / slowest)) };
  });
  const empty = Array.from({ length: count - cells.length }, (): CellView => ({ state: "none", fill: 0 }));
  return {
    cells: [...empty, ...cells],
    checks: latest.length === 1 ? "1 check" : `${latest.length} checks`,
    peak: pings.length === 0 ? "" : `max ${formatPing(slowest)}`,
  };
}

/** The two forms of a monitor: a row of one line and its strip, or a panel with a large figure. */
const FORMS = {
  /** Three parts, and a strip high enough to read a curve from it. */
  panel: { width: 240, height: 112, scales: [2, 1.75, 1.5, 1.25, 1.1, 1] },
  row: { width: 236, height: 45, scales: [1.4, 1.2, 1.1, 1] },
} as const;
export type MonitorForm = keyof typeof FORMS;
/** A column wider than this is split while there are monitors for it. */
const MAX_COLUMN_WIDTH = 620;

/** How the room for the monitors is divided. */
export interface ListLayout {
  readonly form: MonitorForm;
  /** The size of the texts. */
  readonly scale: number;
  readonly columns: number;
  readonly rows: number;
  /** Monitors that are shown; the others have no room. */
  readonly shown: number;
  /** Columns the first one covers, so that an incomplete grid has no hole. */
  readonly span: number;
}

/** A room in layout pixels. */
export interface Box {
  readonly width: number;
  readonly height: number;
  /** The space between two parts. */
  readonly gap: number;
}

/**
 * Divide the room for the monitors: the largest form with which every one fits; when none holds them all, as many whole
 * rows of the smallest as there is room for.
 * @param box the room
 * @param count the number of monitors (at least one)
 * @returns the division
 */
export function listLayout(box: Box, count: number): ListLayout {
  const { width, height, gap } = box;
  const divide = (form: MonitorForm, scale: number): ListLayout => {
    const most = Math.max(1, Math.floor((height + gap) / (FORMS[form].height * scale + gap)));
    const widest = Math.max(1, Math.floor((width + gap) / (FORMS[form].width * scale + gap)));
    const wanted = Math.max(Math.ceil(count / most), Math.ceil(width / MAX_COLUMN_WIDTH));
    const columns = Math.min(wanted, widest, count);
    const shown = Math.min(count, columns * most);
    const rows = Math.ceil(shown / columns);
    return { form, scale, columns, rows, shown, span: 1 + rows * columns - shown };
  };
  for (const form of ["panel", "row"] as const) {
    for (const scale of FORMS[form].scales) {
      if (width < FORMS[form].width * scale || height < FORMS[form].height * scale) continue;
      const layout = divide(form, scale);
      if (layout.shown === count) return layout;
    }
  }
  return divide("row", 1);
}

/** The height of the line below the monitors ("+ 5 more"). */
export const MORE_HEIGHT = 15;
/** The least height of the tiles side by side: label, figure, bar and note. */
const TILES_HEIGHT = 74;
/** The share of the height they get while every monitor still fits, and its limit. */
const TILES_SHARE = 0.15;
const TILES_MAX_HEIGHT = 130;
/** On a long display with few monitors the tiles are stacked: their least height, and that of a monitor below them. */
const STACKED_TILE = 88;
const STACKED_MONITOR = 230;
/** The height a monitor keeps when the stacked tiles take the rest, and the most the tiles take. */
const STACKED_MONITOR_WANTED = 300;
const STACKED_SHARE = 0.55;
/** In landscape the tiles stand in a column: its share of the width (more beside a single monitor) and its limits. */
const SIDE_SHARE = 0.2;
const SIDE_SHARE_SINGLE = 0.3;
const SIDE_MIN = 124;
const SIDE_MAX = 240;
const SIDE_MAX_SINGLE = 360;

/** How the page is divided between the tiles and the monitors. */
export interface BoardLayout extends ListLayout {
  /** Side by side above the monitors, one above the other, or in a column on the left. */
  readonly tiles: "row" | "stack" | "side";
  /** The height of the tiles together, for `side` their width. */
  readonly tilesSize: number;
  /** Not every monitor is shown: the last line says how many are missing. */
  readonly more: boolean;
}

/**
 * Divide the page below the header.
 * @param box the room, with the line below the monitors
 * @param landscape whether the tiles stand beside the monitors
 * @param status the monitors
 * @returns the division
 */
export function boardLayout(box: Box, landscape: boolean, status: UptimekumaStatus): BoardLayout {
  const { width, height, gap } = box;
  const count = status.monitors.length;
  const total = totalOf(status);
  const attempt = (tiles: BoardLayout["tiles"], tilesSize: number): BoardLayout => {
    const list = (room: number): ListLayout =>
      tiles === "side"
        ? listLayout({ width: width - tilesSize - gap, height: room, gap }, count)
        : listLayout({ width, height: room - tilesSize - gap, gap }, count);
    const whole = list(height);
    const more = whole.shown < total;
    return {
      ...(more ? list(height - MORE_HEIGHT - gap) : whole),
      tiles,
      tilesSize: Math.round(tilesSize),
      more,
    };
  };
  if (landscape) {
    const [share, most] = count === 1 ? [SIDE_SHARE_SINGLE, SIDE_MAX_SINGLE] : [SIDE_SHARE, SIDE_MAX];
    return attempt("side", Math.min(most, Math.max(SIDE_MIN, width * share)));
  }
  const stacked = 3 * STACKED_TILE + 2 * gap;
  const free = height - count * gap;
  if (width <= MAX_COLUMN_WIDTH && free - stacked >= count * STACKED_MONITOR) {
    const rest = Math.min(height * STACKED_SHARE, free - count * STACKED_MONITOR_WANTED);
    return attempt("stack", Math.max(stacked, rest));
  }
  const roomy = attempt("row", Math.min(TILES_MAX_HEIGHT, Math.max(TILES_HEIGHT, height * TILES_SHARE)));
  return roomy.more ? attempt("row", TILES_HEIGHT) : roomy;
}
