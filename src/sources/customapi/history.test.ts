import { describe, expect, it } from "vitest";
import { CUSTOMAPI_GRAPH_INTERVALS } from "./intervals";
import { CustomapiHistory } from "./history";

const INTERVAL = 30_000;
const POWER = "power";

function filled(times: number[], value: (index: number) => number | null = (index) => index) {
  const history = new CustomapiHistory(INTERVAL);
  times.forEach((time, index) => history.add(POWER, time * INTERVAL, value(index)));
  return history;
}
const valuesOf = (history: CustomapiHistory) =>
  history.runs(POWER).map((run) => run.map(({ value }) => value));

describe("CustomapiHistory", () => {
  it("covers a fixed number of intervals", () => {
    const history = filled(Array.from({ length: CUSTOMAPI_GRAPH_INTERVALS + 11 }, (_value, index) => index));
    expect(history.spanMs).toBe(INTERVAL * CUSTOMAPI_GRAPH_INTERVALS);
    const [run] = valuesOf(history);
    expect(run).toHaveLength(CUSTOMAPI_GRAPH_INTERVALS + 1);
    expect(run?.[0]).toBe(10);
  });

  it("remembers states, which are no part of a line", () => {
    const history = new CustomapiHistory(INTERVAL);
    history.add(POWER, 0, "good");
    history.add(POWER, INTERVAL, "bad");
    expect(history.points(POWER).map(({ value }) => value)).toEqual(["good", "bad"]);
    expect(history.runs(POWER)).toEqual([]);
    expect(history.points("load")).toEqual([]);
  });

  it("bridges one missing request, not a longer pause", () => {
    expect(valuesOf(filled([0, 1, 3, 4]))).toEqual([[0, 1, 2, 3]]);
    expect(valuesOf(filled([0, 2.5]))).toEqual([[0, 1]]);
    expect(valuesOf(filled([0, 2.6]))).toEqual([[0], [1]]);
    expect(valuesOf(filled([0, 1, 4, 5]))).toEqual([
      [0, 1],
      [2, 3],
    ]);
  });

  it("bridges a slow answer or a retry at a short interval", () => {
    const history = new CustomapiHistory(2000);
    [0, 12_000, 37_000, 62_001].forEach((at, index) => history.add(POWER, at, index));
    expect(valuesOf(history)).toEqual([[0, 1, 2], [3]]);
  });

  it("has a gap where the value was missing", () => {
    expect(valuesOf(filled([0, 1, 2, 3], (index) => (index === 1 ? null : index)))).toEqual([[0], [2, 3]]);
    expect(valuesOf(filled([0, 1], () => null))).toEqual([]);
  });

  it("starts anew when the clock was set back", () => {
    expect(valuesOf(filled([10, 11, 2, 3]))).toEqual([[2, 3]]);
    expect(valuesOf(filled([10, 11, 13, 12]))).toEqual([[3]]);
  });

  it("does not grow without end when it is refreshed out of turn", () => {
    const history = filled(Array.from({ length: 1000 }, () => 5));
    expect(valuesOf(history)[0]).toHaveLength(CUSTOMAPI_GRAPH_INTERVALS * 2);
  });

  it("forgets the graphs that are no longer shown", () => {
    const history = filled([0, 1]);
    history.add("other", 0, 1);
    history.keep(["other"]);
    expect(history.runs(POWER)).toEqual([]);
    expect(history.runs("other")).toHaveLength(1);
  });
});
