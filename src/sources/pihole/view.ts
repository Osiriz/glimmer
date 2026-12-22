/**
 * View model of the Pi-hole card: everything the template writes into the page (texts, the
 * state of the badge, the geometry of the graph) computed from the card, DOM- and zod-free so
 * it is unit-tested in Node and the template page does not bundle the schemas.
 *
 * The clock and the axis of the graph depend on the current time: the page evaluates this on a
 * slow timer and only repaints when the result changed.
 */

import type { PiholeBlocking, PiholeEntry, PiholeGraph, StatusCard } from "./model";
import { formatInteger, PLACEHOLDER } from "../../sourcekit/format";

/** Width and height of the graph's coordinate system (the SVG scales it to its box). */
export const GRAPH_WIDTH = 300;
export const GRAPH_HEIGHT = 44;
/** Space above the highest point (the peak marker) and below the lowest line. */
const GRAPH_TOP = 6;
const GRAPH_BOTTOM = 3;
/** Number of labels under the graph: four times and "Now". */
const AXIS_STEPS = 4;

/** Badge state: drives its colour. */
export type BadgeState = "ok" | "off" | "failed" | "unknown";

/** The header badge ("Active", "Disabled · 4 min", ...). */
export interface BadgeView {
  readonly state: BadgeState;
  readonly text: string;
}

/** One tile of the key figures: the figure and the two small texts of its footer. */
export interface TileView {
  readonly valueText: string;
  readonly footLeft: string;
  readonly footRight: string;
}

/** The lines and the marker of the graph, in the coordinates of the {@link GRAPH_WIDTH} box. */
export interface GraphView {
  readonly peakText: string;
  readonly totalLine: string;
  readonly totalArea: string;
  readonly blockedLine: string;
  readonly blockedArea: string;
  /** The peak marker, null when nothing was queried. */
  readonly peak: { readonly x: number; readonly y: number } | null;
  /** Five labels from the oldest slot to "Now". */
  readonly axis: readonly string[];
}

/** One row of a top list. */
export interface RowView {
  readonly label: string;
  readonly countText: string;
}

/** Everything the page shows for a status card. */
export interface StatusView {
  readonly stale: boolean;
  readonly badge: BadgeView;
  readonly clockText: string;
  readonly dnsText: string;
  readonly total: TileView;
  readonly blocked: TileView;
  readonly percent: TileView;
  readonly domains: TileView;
  readonly graph: GraphView | null;
  readonly topBlocked: readonly RowView[];
  readonly topPermitted: readonly RowView[];
  readonly topClients: readonly RowView[];
}

/**
 * A clock time.
 * @param ms the time in epoch ms
 * @returns "HH:mm" in the local time zone, 24 hour clock
 */
export function formatClock(ms: number): string {
  return new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
}

/**
 * A percentage with one decimal.
 * @param percent the percentage, null when unknown
 * @returns for example "24.8%", or the placeholder
 */
export function formatShare(percent: number | null): string {
  return percent === null ? PLACEHOLDER : `${percent.toFixed(1)}%`;
}

/**
 * The header badge for the blocking state.
 * @param blocking the state Pi-hole reports
 * @param disabledMinutes the minutes until a temporary disable ends, null when none runs
 * @returns the badge state and text
 */
export function blockingBadge(blocking: PiholeBlocking, disabledMinutes: number | null): BadgeView {
  switch (blocking) {
    case "enabled":
      return { state: "ok", text: "Active" };
    case "disabled":
      return {
        state: "off",
        text: disabledMinutes === null ? "Disabled" : `Disabled · ${disabledMinutes} min`,
      };
    case "failed":
      return { state: "failed", text: "Failed" };
    default:
      return { state: "unknown", text: "Unknown" };
  }
}

/**
 * The text under the number of domains on the block lists.
 * @param days whole days since the lists were updated, null when unknown
 * @returns for example "updated today" or "updated 3 d ago"
 */
export function gravityAgeText(days: number | null): string {
  if (days === null) return PLACEHOLDER;
  return days === 0 ? "updated today" : `updated ${days} d ago`;
}

/**
 * The queries per second.
 * @param perSecond the average, one decimal
 * @returns for example "0.5 q/s"
 */
export function formatRate(perSecond: number): string {
  return `${perSecond.toFixed(1)} q/s`;
}

/**
 * The rows of a top list.
 * @param entries the entries of the card
 * @returns the label and the formatted count of each
 */
function rows(entries: readonly PiholeEntry[]): RowView[] {
  return entries.map((entry) => ({ label: entry.label, countText: formatInteger(entry.count) }));
}

/**
 * The number of a count that may be unknown.
 * @param count the count, null when unknown
 * @returns the formatted count or the placeholder
 */
function countOrPlaceholder(count: number | null): string {
  return count === null ? PLACEHOLDER : formatInteger(count);
}

/**
 * Round to one decimal (coordinates).
 * @param value the number
 * @returns the number with one decimal
 */
function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * The lines of the graph.
 * @param graph the graph of the card (at least two points)
 * @returns the view of the graph
 */
export function buildGraphView(graph: PiholeGraph): GraphView {
  const points = graph.total.length;
  const highest = Math.max(...graph.total);
  // Both lines share one scale (blocked is part of the total); an empty day stays on the floor.
  const scale = Math.max(highest, 1);
  const floor = GRAPH_HEIGHT - GRAPH_BOTTOM;
  const height = floor - GRAPH_TOP;
  const x = (index: number): number => round1((index * GRAPH_WIDTH) / (points - 1));
  const y = (value: number): number => round1(floor - (value / scale) * height);
  const line = (values: readonly number[]): string =>
    values.map((value, index) => `${x(index)},${y(value)}`).join(" ");
  const area = (values: readonly number[]): string =>
    `M0,${GRAPH_HEIGHT} L${line(values).replaceAll(" ", " L")} L${GRAPH_WIDTH},${GRAPH_HEIGHT} Z`;

  const peakIndex = graph.total.indexOf(highest);
  const slotMs = (graph.endMs - graph.startMs) / (points - 1);
  const peakMs = graph.startMs + peakIndex * slotMs;
  const axis = Array.from({ length: AXIS_STEPS }, (_unused, step) =>
    formatClock(graph.startMs + (step * (graph.endMs - graph.startMs)) / AXIS_STEPS),
  );
  return {
    peakText: highest > 0 ? `Peak ${formatClock(peakMs)}` : "",
    totalLine: line(graph.total),
    totalArea: area(graph.total),
    blockedLine: line(graph.blocked),
    blockedArea: area(graph.blocked),
    peak: highest > 0 ? { x: x(peakIndex), y: y(highest) } : null,
    axis: [...axis, "Now"],
  };
}

/**
 * Everything the page shows for a status card.
 * @param card the status card
 * @param nowMs the current time in epoch ms (the clock)
 * @returns the view model
 */
export function buildStatusView(card: StatusCard, nowMs: number): StatusView {
  return {
    stale: card.stale,
    badge: blockingBadge(card.blocking, card.disabledMinutes),
    clockText: formatClock(nowMs),
    dnsText: `DNS ${card.upstreamMs === null ? PLACEHOLDER : `${card.upstreamMs} ms`} · ${formatShare(card.cachedPercent)}`,
    total: {
      valueText: formatInteger(card.total),
      footLeft: `${countOrPlaceholder(card.activeClients)} clients`,
      footRight: formatRate(card.queriesPerSecond),
    },
    blocked: { valueText: formatInteger(card.blocked), footLeft: "last 24 h", footRight: "" },
    percent: {
      valueText: formatShare(card.percentBlocked),
      footLeft: `${formatInteger(card.uniqueDomains)} unique`,
      footRight: "",
    },
    domains: {
      valueText: countOrPlaceholder(card.domainsOnLists),
      footLeft: gravityAgeText(card.gravityAgeDays),
      footRight: "",
    },
    graph: card.graph === null ? null : buildGraphView(card.graph),
    topBlocked: rows(card.topBlocked),
    topPermitted: rows(card.topPermitted),
    topClients: rows(card.topClients),
  };
}
