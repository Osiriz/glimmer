/** Sums up the history of a value in the cells of its strip, and divides a bar into blocks. Without zod, because the card page bundles this file. */

import type { HistoryTrack } from "./model";

/** What the colour of a cell says: the level of a number or a state. */
export type CellMark = HistoryTrack["points"][number][2];

/** A cell. */
export interface CellView {
  /** `none`: nothing was asked in this time. */
  readonly mark: CellMark | "none";
  /** The height in percent. */
  readonly fill: number;
}

/**
 * How the marks rank in a cell, the one that wins first: a short outage must stay visible. A number that is not known only counts
 * without any other; a state that is not known is worse than a good one, and "on" is seen before anything else. Colours the
 * user picked are ranked by how alarming they look.
 */
const RANKS: Readonly<Record<CellMark, number>> = {
  bad: 1,
  critical: 2,
  red: 3,
  orange: 4,
  warn: 5,
  yellow: 6,
  normal: 7,
  on: 8,
  purple: 9,
  blue: 10,
  unknown: 11,
  gray: 12,
  good: 13,
  green: 14,
  off: 15,
};

/** A value at the lower end of the axis is still a value. */
const MIN_FILL = 4;

/**
 * One cell.
 * @param points what was read in its time
 * @returns the average of the numbers and the worst mark
 */
function cellOf(points: HistoryTrack["points"]): CellView {
  const [mark] = points.map(([, , each]) => each).toSorted((a, b) => RANKS[a] - RANKS[b]);
  if (mark === undefined) return { mark: "none", fill: 0 };
  const heights = points.flatMap(([, height]) => (height === null ? [] : [height]));
  // A state, or a number that is not known.
  if (heights.length === 0) return { mark, fill: 100 };
  const average = heights.reduce((total, height) => total + height, 0) / heights.length;
  return { mark, fill: Math.max(MIN_FILL, Math.round(average) / 10) };
}

/**
 * Divide the history into cells. Their borders are fixed points in time, so a cell keeps its values while the strip moves
 * on; only the last one still changes. A cell in which nothing was read has the value before when that is no gap: with a
 * short interval, an answer can take longer than the time of a cell.
 * @param track the history
 * @param count the number of cells
 * @returns the cells, the latest last
 */
export function historyCells(track: HistoryTrack, count: number): readonly CellView[] {
  const cellMs = track.spanMs / count;
  const first = Math.floor(track.end / cellMs) - count + 1;
  const cells = Array.from({ length: count }, (): HistoryTrack["points"][number][] => []);
  for (const point of track.points) cells[Math.floor(point[0] / cellMs) - first]?.push(point);
  return cells.map((points, index) => {
    if (points.length > 0) return cellOf(points);
    const from = (first + index) * cellMs;
    const before = track.points.findLast(([at]) => at < from);
    const next = track.points.find(([at]) => at >= from)?.[0] ?? track.end;
    return cellOf(before !== undefined && next - before[0] <= track.gapMs ? [before] : []);
  });
}

/** How many blocks a bar can have, each a round share of it, and the least width of one with its gap. */
const SEGMENTS = [20, 10] as const;
const LEAST_SEGMENTS = 5;
const SEGMENT_PITCH = 7;

/**
 * The number of blocks of a bar.
 * @param width the width of the bar in layout pixels
 * @returns as many as can be told apart
 */
export const segmentsIn = (width: number): number =>
  SEGMENTS.find((count) => width >= count * SEGMENT_PITCH) ?? LEAST_SEGMENTS;

/**
 * Which blocks of a bar are lit. Only an empty bar has none and only a full one has all of them.
 * @param fill its length in percent
 * @param count the number of blocks
 * @returns one answer per block
 */
export function litSegments(fill: number, count: number): readonly boolean[] {
  const nearest = Math.round((fill / 100) * count);
  const lit = fill <= 0 ? 0 : fill >= 100 ? count : Math.min(count - 1, Math.max(1, nearest));
  return Array.from({ length: count }, (_block, index) => index < lit);
}
