/**
 * The values of the graphs over time. In memory only; it belongs to one address and interval and survives the change to
 * another content source, so that a graph does not start anew each time it is its turn. While nothing was asked, the
 * graph has a gap.
 */

import { CUSTOMAPI_GRAPH_INTERVALS } from "./intervals";
import type { DotTone } from "./model";

/** One value and when it was read. */
export interface HistoryPoint {
  readonly at: number;
  /** A number as it is in the answer, or a state; null when it was missing. */
  readonly value: number | DotTone | null;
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

  /** @returns the longest pause between two points that is no gap, in ms */
  get gapMs(): number {
    return Math.max(this.intervalMs * GAP_INTERVALS, GAP_MIN_MS);
  }

  /**
   * Forget the values of the graphs that are no longer shown.
   * @param keys the keys of the graphs
   */
  keep(keys: readonly string[]): void {
    const wanted = new Set(keys);
    for (const key of this.series.keys()) if (!wanted.has(key)) this.series.delete(key);
  }

  /**
   * Whether a graph has been given a value before.
   * @param key the key of the graph
   * @returns true when it has
   */
  has(key: string): boolean {
    return this.series.has(key);
  }

  /**
   * Add a value.
   * @param key the key of the graph
   * @param at when it was read
   * @param value the value, null when it is missing
   */
  add(key: string, at: number, value: HistoryPoint["value"]): void {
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
   * Everything that was read of a value.
   * @param key the key of the graph
   * @returns the points, oldest first
   */
  points(key: string): readonly HistoryPoint[] {
    return this.series.get(key) ?? [];
  }

  /**
   * The known numbers of a graph, divided where there is a gap.
   * @param key the key of the graph
   * @returns the runs, oldest first, none of them empty
   */
  runs(key: string): readonly (readonly { readonly at: number; readonly value: number }[])[] {
    const runs: { at: number; value: number }[][] = [];
    let before: number | null = null;
    for (const { at, value } of this.points(key)) {
      if (typeof value === "number") {
        if (before === null || at - before > this.gapMs) runs.push([]);
        runs.at(-1)?.push({ at, value });
      }
      before = typeof value === "number" ? at : null;
    }
    return runs;
  }
}
