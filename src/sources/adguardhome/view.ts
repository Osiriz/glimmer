/**
 * View model of the AdGuard Home card: everything the template writes into the page (texts, the
 * state of the badge, the geometry of the graph) computed from the card, DOM- and zod-free so it
 * is unit-tested in Node and the template page does not bundle the schemas.
 *
 * Only the clock depends on the current time: the page evaluates this on a slow timer and only
 * repaints when the result changed.
 */

import type { AdguardhomeEntry, AdguardhomeGraph, Protection, Share, StatusCard } from "./model";
import { formatClock, formatCount, PLACEHOLDER } from "../../sourcekit/format";
import { buildQueryGraph } from "../../sourcekit/queryGraph";
import type { QueryGraph } from "../../sourcekit/queryGraph";
import { buildRoundDnsView } from "../../sourcekit/roundDns";
import type { RoundDnsView } from "../../sourcekit/roundDns";

/** Number of labels under the graph: four times and "Now". */
const AXIS_STEPS = 4;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** Badge state: drives its colour. */
export type BadgeState = "ok" | "paused" | "off" | "unknown";

/** The header badge ("Protected", "Paused · 4 min", ...). */
export interface BadgeView {
  readonly state: BadgeState;
  readonly text: string;
}

/** One tile of the key figures: the figure and the small text below it. */
export interface TileView {
  readonly valueText: string;
  readonly footText: string;
}

/** The graph with its texts. */
export interface GraphView extends QueryGraph {
  readonly peakText: string;
  /** Five labels from the oldest slot to "Now". */
  readonly axis: readonly string[];
}

/** One row of a top list. */
export interface RowView {
  readonly label: string;
  readonly valueText: string;
}

/** Everything the page shows for a status card. */
export interface StatusView {
  readonly stale: boolean;
  readonly badge: BadgeView;
  readonly clockText: string;
  readonly averageText: string;
  readonly total: TileView;
  readonly blocked: TileView;
  readonly threats: TileView;
  readonly adult: TileView;
  readonly graph: GraphView | null;
  readonly topBlocked: readonly RowView[];
  readonly topQueried: readonly RowView[];
  readonly topClients: readonly RowView[];
  readonly topUpstreams: readonly RowView[];
  readonly round: RoundDnsView;
}

/**
 * The header badge for the state of the protection.
 * @param protection the state
 * @param pausedMinutes the minutes until a pause ends, null when none runs
 * @returns the badge state and text
 */
export function protectionBadge(protection: Protection, pausedMinutes: number | null): BadgeView {
  switch (protection) {
    case "enabled":
      return { state: "ok", text: "Protected" };
    case "disabled":
      return pausedMinutes === null
        ? { state: "off", text: "Protection off" }
        : { state: "paused", text: `Paused · ${formatMinutes(pausedMinutes)}` };
    case "stopped":
      return { state: "off", text: "DNS stopped" };
    default:
      return { state: "unknown", text: "Unknown" };
  }
}

/**
 * The length of a pause (AdGuard Home offers up to a day).
 * @param minutes whole minutes
 * @returns for example "4 min" or "23 h"
 */
export function formatMinutes(minutes: number): string {
  return minutes < 100 ? `${minutes} min` : `${Math.round(minutes / 60)} h`;
}

/**
 * The share of a figure in all queries.
 * @param share the figure and its share
 * @param share.percent the share with one decimal, null when nothing was queried
 * @param share.count the figure
 * @returns for example "20.5%", "<0.1%" for a share that would round to nothing, or the placeholder
 */
export function formatShare({ percent, count }: Share): string {
  if (percent === null) return PLACEHOLDER;
  return percent === 0 && count > 0 ? "<0.1%" : `${percent.toFixed(1)}%`;
}

/**
 * A response time.
 * @param ms whole milliseconds, null when unknown
 * @returns for example "18 ms", "<1 ms" or the placeholder
 */
export function formatLatency(ms: number | null): string {
  if (ms === null) return PLACEHOLDER;
  return ms === 0 ? "<1 ms" : `${formatCount(ms)} ms`;
}

/**
 * The period of the figures.
 * @param period the period
 * @param period.unit its unit
 * @param period.count its length
 * @returns for example "last 24 h" or "last 7 d"
 */
export function periodText({ unit, count }: StatusCard["period"]): string {
  return `last ${count} ${unit === "hours" ? "h" : "d"}`;
}

/**
 * The time of a slot of the graph.
 * @param startMs its start in epoch ms
 * @param unit its length
 * @returns the local clock time of an hour, the date of a day (AdGuard Home counts days in UTC)
 */
export function slotText(startMs: number, unit: StatusCard["period"]["unit"]): string {
  if (unit === "hours") return formatClock(startMs);
  return new Date(startMs).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/**
 * The lines of the graph and its texts.
 * @param graph the graph of the card (at least two points)
 * @param unit the length of its slots
 * @returns the view of the graph
 */
export function buildGraphView(graph: AdguardhomeGraph, unit: StatusCard["period"]["unit"]): GraphView {
  const lines = buildQueryGraph(graph.total, graph.blocked);
  const slotMs = unit === "hours" ? HOUR_MS : DAY_MS;
  const last = graph.total.length - 1;
  const time = (slot: number): string => slotText(graph.endMs - (last - slot) * slotMs, unit);
  // Labels stand at the quarters of the width, so they name the time there and not the nearest slot.
  const axis = Array.from({ length: AXIS_STEPS }, (_unused, step) => time((step * last) / AXIS_STEPS));
  return {
    ...lines,
    peakText: lines.peak === null ? "" : `Peak ${time(lines.peak.index)}`,
    axis: [...axis, "Now"],
  };
}

/**
 * A tile for a share of the queries.
 * @param share the figure
 * @returns the figure and its share
 */
function shareTile(share: Share): TileView {
  return { valueText: formatCount(share.count), footText: formatShare(share) };
}

/**
 * The rows of a top list.
 * @param entries the entries of the card
 * @returns the label and the formatted count of each
 */
function rows(entries: readonly AdguardhomeEntry[]): RowView[] {
  return entries.map(({ label, count }) => ({ label, valueText: formatCount(count) }));
}

/**
 * Everything the page shows for a status card.
 * @param card the status card
 * @param nowMs the current time in epoch ms (the clock)
 * @returns the view model
 */
export function buildStatusView(card: StatusCard, nowMs: number): StatusView {
  const view = {
    stale: card.stale,
    badge: protectionBadge(card.protection, card.pausedMinutes),
    clockText: formatClock(nowMs),
    averageText: `Ø ${formatLatency(card.averageMs)}`,
    total: { valueText: formatCount(card.total), footText: periodText(card.period) },
    blocked: shareTile(card.blocked),
    threats: shareTile(card.threats),
    adult: shareTile(card.adult),
    graph: card.graph === null ? null : buildGraphView(card.graph, card.period.unit),
    topBlocked: rows(card.topBlocked),
    topQueried: rows(card.topQueried),
    topClients: rows(card.topClients),
    topUpstreams: card.topUpstreams.map(({ label, averageMs }) => ({
      label,
      valueText: formatLatency(averageMs),
    })),
  };
  return {
    ...view,
    round: buildRoundDnsView({
      titleAccent: "",
      titleRest: "AdGuard Home",
      percent: card.total === 0 ? null : card.blocked.percent,
      percentText: view.blocked.footText,
      blockedText: view.blocked.valueText,
      totalText: view.total.valueText,
      state: view.badge.state,
      stateText: view.badge.text,
      stale: view.stale,
      graph: view.graph,
      blockedColor: "var(--round-blocked)",
      totalColor: "var(--round-total)",
    }),
  };
}
