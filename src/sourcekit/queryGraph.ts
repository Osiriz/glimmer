/**
 * The geometry of the graph of a DNS server (Pi-hole, AdGuard Home): all queries and the blocked ones over time as
 * SVG lines and areas on one scale. DOM- and zod-free, so the card pages bundle it and it is unit-tested in Node.
 */

/** Width and height of the graph's coordinate system (the SVG scales it to its box). */
export const GRAPH_WIDTH = 300;
export const GRAPH_HEIGHT = 44;
/** Space above the highest point (the peak marker) and below the lowest line. */
const GRAPH_TOP = 6;
const GRAPH_BOTTOM = 3;

/** The lines and the peak, in the coordinates of the {@link GRAPH_WIDTH} box. */
export interface QueryGraph {
  readonly totalLine: string;
  readonly totalArea: string;
  readonly blockedLine: string;
  readonly blockedArea: string;
  /** The highest point of the total and its slot, null when nothing was queried. */
  readonly peak: { readonly x: number; readonly y: number; readonly index: number } | null;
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
 * @param total all queries per slot, oldest first (at least two)
 * @param blocked the blocked ones per slot (part of the total)
 * @returns the lines, the areas below them and the peak
 */
export function buildQueryGraph(total: readonly number[], blocked: readonly number[]): QueryGraph {
  const highest = Math.max(...total);
  // Both lines share one scale (blocked is part of the total); an empty day stays on the floor.
  const scale = Math.max(highest, 1);
  const floor = GRAPH_HEIGHT - GRAPH_BOTTOM;
  const height = floor - GRAPH_TOP;
  const x = (index: number): number => round1((index * GRAPH_WIDTH) / (total.length - 1));
  const y = (value: number): number => round1(floor - (value / scale) * height);
  const line = (values: readonly number[]): string =>
    values.map((value, index) => `${x(index)},${y(value)}`).join(" ");
  const area = (values: readonly number[]): string =>
    `M0,${GRAPH_HEIGHT} L${line(values).replaceAll(" ", " L")} L${GRAPH_WIDTH},${GRAPH_HEIGHT} Z`;
  const index = total.indexOf(highest);
  return {
    totalLine: line(total),
    totalArea: area(total),
    blockedLine: line(blocked),
    blockedArea: area(blocked),
    peak: highest > 0 ? { x: x(index), y: y(highest), index } : null,
  };
}
