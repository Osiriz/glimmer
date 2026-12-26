/**
 * The values of the graphs over time. In memory only; it belongs to one address and interval and survives the change to
 * another content source, so that a graph does not start anew each time it is its turn. While nothing was asked, the
 * graph has a gap.
 */

import { CUSTOMAPI_GRAPH_INTERVALS } from "./intervals";
import type { Path } from "./model";

/** One value and when it was read. */
export interface HistoryPoint {
  readonly at: number;
  /** As it is in the answer, null when it was missing. */
  readonly value: number | null;
}

/** A pause of more than this many intervals is a gap: one failed request is none. */
const GAP_INTERVALS = 2.5;
/** But never a shorter one: a slow answer, or the wait after a failed request, is longer than a short interval. */
const GAP_MIN_MS = 25_000;

/** The history of all graphs. */
export class CustomapiHistory {
  private readonly intervalMs: number;
  private readonly series = new Map<string, HistoryPoint[]>();

  /** @param intervalMs the time between two requests */
  constructor(intervalMs: number) {
    this.intervalMs = intervalMs;
  }

  /** @returns the time a graph covers, in ms */
  get spanMs(): number {
    return this.intervalMs * CUSTOMAPI_GRAPH_INTERVALS;
  }

  /**
   * Forget the values of the graphs that are no longer shown.
   * @param paths the paths of the graphs
   */
  keep(paths: readonly Path[]): void {
    const wanted = new Set(paths.map((path) => JSON.stringify(path)));
    for (const key of this.series.keys()) if (!wanted.has(key)) this.series.delete(key);
  }

  /**
   * Whether a graph has been given a value before.
   * @param path the path of the graph
   * @returns true when it has
   */
  has(path: Path): boolean {
    return this.series.has(JSON.stringify(path));
  }

  /**
   * Add a value.
   * @param path the path of the graph
   * @param at when it was read
   * @param value the value, null when it is missing
   */
  add(path: Path, at: number, value: number | null): void {
    const key = JSON.stringify(path);
    const points = this.series.get(key) ?? [];
    // A point after this one: the clock was set back, and the times before no longer fit.
    const last = points.at(-1);
    if (last !== undefined && last.at > at) points.length = 0;
    points.push({ at, value });
    // Two of a time can only come from a refresh out of turn, so there is a limit for the number as well.
    while (
      points.length > CUSTOMAPI_GRAPH_INTERVALS * 2 ||
      (points[0] as HistoryPoint).at < at - this.spanMs
    ) {
      points.shift();
    }
    this.series.set(key, points);
  }

  /**
   * The known values of a graph, divided where there is a gap.
   * @param path the path of the graph
   * @returns the runs, oldest first, none of them empty
   */
  runs(path: Path): readonly (readonly { readonly at: number; readonly value: number }[])[] {
    const gapMs = Math.max(this.intervalMs * GAP_INTERVALS, GAP_MIN_MS);
    const runs: { at: number; value: number }[][] = [];
    let before: number | null = null;
    for (const { at, value } of this.series.get(JSON.stringify(path)) ?? []) {
      if (value !== null) {
        if (before === null || at - before > gapMs) runs.push([]);
        runs.at(-1)?.push({ at, value });
      }
      before = value === null ? null : at;
    }
    return runs;
  }
}
