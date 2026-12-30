/**
 * The round view of the sensor cards (LibreHardwareMonitor, Beszel): what it shows and the geometry of its rings and
 * graph. Pure; `card/roundMeter.ts` writes it into the page (meterRound.html).
 */

import { arcPath } from "./roundShapes";
import type { RoundStroke } from "./roundShapes";

/** The colours of the up to three rings, in their order. */
export const ROUND_METER_COLORS = ["var(--accent)", "var(--accent-2)", "var(--accent-3)"] as const;

/** The colour of the unlit part; set by the style sheet for both themes. */
const TRACK = "var(--round-track)";

/** One ring of the overview with its row of text. */
export interface RoundValue {
  readonly name: string;
  /** 0–100, null when unknown (no number, an empty ring). */
  readonly percent: number | null;
  /** The figure beside the number, for example "51°C" ("" leaves it out). */
  readonly note: string;
  /** Whether the figure says that something is wrong. */
  readonly alert?: boolean;
}

/** Up to three values, a ring and a row each. */
export interface RoundOverview {
  readonly kind: "overview";
  readonly rows: readonly RoundValue[];
  /** A line below the rows ("" while nothing is wrong). */
  readonly issuesText: string;
  /** "" while the values are live. */
  readonly stateText: string;
}

/** One value over the whole display, with its temperature and graph. */
export interface RoundSingle {
  readonly kind: "single";
  readonly name: string;
  readonly percent: number | null;
  readonly tempC: number | null;
  readonly tempText: string;
  readonly clockText: string;
  /** The lines of the history, null without one. */
  readonly graph: {
    readonly viewBox: string;
    readonly load: string;
    readonly temp: string;
  } | null;
  readonly stateText: string;
}

/** The round view of a sensor card. */
export type RoundMeter = RoundOverview | RoundSingle;

/**
 * A lit arc on its track.
 * @param radius the radius
 * @param width the width of the line
 * @param percent the lit share, null or 0 for none
 * @param color the colour of the lit part
 * @param from the start angle
 * @param sweep the angle of the whole arc
 * @returns the strokes
 */
function meterArc(
  radius: number,
  width: number,
  percent: number | null,
  color: string,
  from: number,
  sweep: number,
): RoundStroke[] {
  const strokes = [{ d: arcPath(radius, from, from + sweep), color: TRACK, width }];
  const share = Math.min(100, Math.max(0, percent ?? 0)) / 100;
  if (share > 0) strokes.push({ d: arcPath(radius, from, from + sweep * share), color, width });
  return strokes;
}

/**
 * The rings of a view: one per value around the display, or the load and the temperature as two open arcs.
 * @param meter the view
 * @returns the strokes, in painting order
 */
export function roundMeterStrokes(meter: RoundMeter): RoundStroke[] {
  if (meter.kind === "single") {
    const temp = meter.tempC === null ? [] : meterArc(200, 9, meter.tempC, ROUND_METER_COLORS[1], 225, 270);
    return [...meterArc(224, 20, meter.percent, ROUND_METER_COLORS[0], 225, 270), ...temp];
  }
  const compact = meter.issuesText !== "";
  return ROUND_METER_COLORS.flatMap((color, index) => {
    const row = meter.rows[index];
    if (!row) return [];
    const radius = compact ? 227 - index * 19 : 225 - index * 24;
    return meterArc(radius, compact ? 14 : 17, row.percent, color, 0, 360);
  });
}

/**
 * Where a row of text stands: the rows are centred as a block, so two or one leave no hole.
 * @param index the row
 * @param count how many rows there are
 * @param compact whether a line stands below the rows
 * @returns the distance from the top
 */
export function roundRowTop(index: number, count: number, compact: boolean): number {
  const step = compact ? 78 : 86;
  return (compact ? 100 : 114) + ((3 - count) * step) / 2 + index * step;
}

/**
 * The area under a graph line that may be broken where values are unknown.
 * @param line the path of the line ("M1 50L2 40M5 30L6 20"), y 100 is the bottom
 * @returns a closed path below every piece of the line
 */
export function areaPath(line: string): string {
  return line
    .split("M")
    .filter((piece) => piece !== "")
    .map((piece) => {
      const xs = piece.split("L").map((point) => point.split(" ")[0]);
      return `M${piece}L${xs.at(-1)} 100L${xs[0]} 100Z`;
    })
    .join("");
}
