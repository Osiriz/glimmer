/** Sums up the history of a value in the cells of its strip. Without zod, because the card page bundles this file. */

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
 * The marks, the one that wins in a cell first: a short outage must stay visible. A number that is not known only counts
 * without any other; a state that is not known is worse than a good one, and "on" is seen before anything else.
 */
const RANKING: readonly CellMark[] = ["bad", "critical", "warn", "normal", "on", "unknown", "good", "off"];

/** A value at the lower end of the axis is still a value. */
const MIN_FILL = 4;

/**
 * One cell.
 * @param points what was read in its time
 * @returns the average of the numbers and the worst mark
 */
function cellOf(points: HistoryTrack["points"]): CellView {
  const marks = new Set(points.map(([, , mark]) => mark));
  const mark = RANKING.find((each) => marks.has(each));
  if (mark === undefined) return { mark: "none", fill: 0 };
  const heights = points.flatMap(([, height]) => (height === null ? [] : [height]));
  // A state, or a number that is not known.
  if (heights.length === 0) return { mark, fill: 100 };
  const average = heights.reduce((total, height) => total + height, 0) / heights.length;
  return { mark, fill: Math.max(MIN_FILL, Math.round(average) / 10) };
}

/**
 * Divide the history into cells. Their borders are fixed points in time, so a cell keeps its values while the strip moves
 * on; only the last one still changes.
 * @param track the history
 * @param count the number of cells
 * @returns the cells, the latest last
 */
export function historyCells(track: HistoryTrack, count: number): readonly CellView[] {
  const cellMs = track.spanMs / count;
  const first = Math.floor(track.end / cellMs) - count + 1;
  const cells = Array.from({ length: count }, (): HistoryTrack["points"][number][] => []);
  for (const point of track.points) cells[Math.floor(point[0] / cellMs) - first]?.push(point);
  return cells.map(cellOf);
}
