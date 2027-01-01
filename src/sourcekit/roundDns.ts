/** The shared round view for DNS statistics cards (Pi-hole and AdGuard Home). */

import { arcPath, ROUND_TRACK } from "./roundShapes";
import type { RoundStroke } from "./roundShapes";
import { GRAPH_HEIGHT, GRAPH_WIDTH } from "./queryGraph";
import type { QueryGraph } from "./queryGraph";

/** Data shared by the two DNS card view models. */
export interface RoundDnsInput {
  /** The coloured part of the heading. */
  readonly titleAccent: string;
  /** The rest of the heading. */
  readonly titleRest: string;
  /** The blocked share, null when unknown. */
  readonly percent: number | null;
  /** The formatted percentage. */
  readonly percentText: string;
  /** The formatted blocked count. */
  readonly blockedText: string;
  /** The formatted total count. */
  readonly totalText: string;
  /** The state badge state. */
  readonly state: "ok" | "off" | "failed" | "paused" | "unknown";
  /** The state badge text. */
  readonly stateText: string;
  /** Whether the card's data may be stale. */
  readonly stale: boolean;
  /** The query graph, or null when no history is available. */
  readonly graph: Pick<QueryGraph, "totalLine" | "blockedLine"> | null;
  /** The main colour of the blocked share. */
  readonly blockedColor: string;
  /** The main colour of all queries in the graph. */
  readonly totalColor: string;
}

/** The rendered text and geometry of a DNS round card. */
export interface RoundDnsView {
  /** The coloured part of the heading. */
  readonly titleAccent: string;
  /** The rest of the heading. */
  readonly titleRest: string;
  /** The percentage and its arc; null when unknown. */
  readonly percentText: string;
  /** The state or blocked label. */
  readonly stateText: string;
  /** The state of the card, for stable styling hooks. */
  readonly state: RoundDnsInput["state"];
  /** Whether the figures may be outdated. */
  readonly stale: boolean;
  /** The formatted blocked and total counts. */
  readonly countText: string;
  /** The track and lit share arc. */
  readonly rings: readonly RoundStroke[];
  /** The line and filled area for all queries, or empty when there is no graph. */
  readonly totalLine: string;
  readonly totalArea: string;
  /** The line and filled area for blocked queries, or empty when there is no graph. */
  readonly blockedLine: string;
  readonly blockedArea: string;
  /** All query line colour. */
  readonly totalColor: string;
  /** Blocked query line colour. */
  readonly blockedColor: string;
}

const ARC_RADIUS = 224;
const ARC_WIDTH = 20;
const ARC_START = 225;
const ARC_SWEEP = 270;
const GRAPH_X = 104;
const GRAPH_Y = 294;
const ROUND_GRAPH_WIDTH = 272;
const ROUND_GRAPH_HEIGHT = 88;
const GRAPH_BASE = GRAPH_Y + ROUND_GRAPH_HEIGHT;

/**
 * Maps a query-graph point list to a path in the 480px round-card coordinate system.
 * @param points the generated points, in `x,y x,y` form
 * @returns the SVG path
 */
function graphPath(points: string): string {
  const mapped: string[] = [];
  for (const point of points.split(/\s/)) {
    // An empty piece has no second number, so the check below leaves it out.
    const [rawX, rawY] = point.split(",");
    const x = Number(rawX);
    const y = Number(rawY);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const px = GRAPH_X + (x / GRAPH_WIDTH) * ROUND_GRAPH_WIDTH;
    const py = GRAPH_Y + (y / GRAPH_HEIGHT) * ROUND_GRAPH_HEIGHT;
    mapped.push(`${mapped.length === 0 ? "M" : "L"}${Math.round(px * 10) / 10} ${Math.round(py * 10) / 10}`);
  }
  return mapped.join("");
}

/**
 * Builds the shared fixed geometry and state labels for a DNS round card.
 * @param input the source's formatted view-model fields and fixed colours
 * @returns the round view
 */
export function buildRoundDnsView(input: RoundDnsInput): RoundDnsView {
  const share = Math.min(100, Math.max(0, input.percent ?? 0));
  const rings: RoundStroke[] = [
    { d: arcPath(ARC_RADIUS, ARC_START, ARC_START + ARC_SWEEP), color: ROUND_TRACK, width: ARC_WIDTH },
  ];
  if (share > 0) {
    rings.push({
      d: arcPath(ARC_RADIUS, ARC_START, ARC_START + (ARC_SWEEP * share) / 100),
      color: input.blockedColor,
      width: ARC_WIDTH,
    });
  }
  const label = input.state === "ok" ? "blocked" : input.stateText;
  const stateText = input.stale ? (input.state === "ok" ? "Stale" : `${label} · stale`) : label;
  const totalLine = input.graph === null ? "" : graphPath(input.graph.totalLine);
  const blockedLine = input.graph === null ? "" : graphPath(input.graph.blockedLine);
  return {
    titleAccent: input.titleAccent,
    titleRest: input.titleRest,
    percentText: input.percent === null ? "—" : input.percentText,
    stateText,
    state: input.state,
    stale: input.stale,
    countText: `${input.blockedText} of ${input.totalText}`,
    rings,
    totalLine,
    totalArea:
      totalLine === ""
        ? ""
        : `${totalLine}L${GRAPH_X + ROUND_GRAPH_WIDTH} ${GRAPH_BASE}L${GRAPH_X} ${GRAPH_BASE}Z`,
    blockedLine,
    blockedArea:
      blockedLine === ""
        ? ""
        : `${blockedLine}L${GRAPH_X + ROUND_GRAPH_WIDTH} ${GRAPH_BASE}L${GRAPH_X} ${GRAPH_BASE}Z`,
    totalColor: input.totalColor,
    blockedColor: input.blockedColor,
  };
}
