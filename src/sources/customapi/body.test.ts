import { describe, expect, it } from "vitest";
import type { DataValue } from "./answer";
import { CUSTOMAPI_MAX_ROWS, CUSTOMAPI_TEXT_MAX_LENGTH } from "./constants";
import { CustomapiDataSchema } from "./model";
import type {
  Column,
  CustomapiSetup,
  Display,
  EntriesDisplay,
  EntriesReading,
  NumberDisplay,
  Reading,
} from "./model";
import { entriesDisplay, NO_ALERT, numberDisplay, pathOf, valuesSetup } from "./testData";
import {
  beyondEnds,
  buildBody,
  changesWithTime,
  hasPickedValues,
  lineOf,
  recordGraphs,
  seedGraphs,
} from "./body";
import { CustomapiHistory } from "./history";
import { chartScale } from "./numbers";

const NOW = Date.UTC(2026, 11, 25, 12);
const INTERVAL = 30_000;

// The content, which always has to be one the card accepts.
function bodyOf(setup: CustomapiSetup, data: DataValue, history = new CustomapiHistory(INTERVAL)) {
  return CustomapiDataSchema.parse(buildBody(setup, data, history, NOW, false));
}
function readingOf(display: Display, value?: DataValue): Reading {
  const setup = valuesSetup([{ label: "x", path: pathOf("x"), display }]);
  const [card] = bodyOf(setup, value === undefined ? {} : { x: value }).cards;
  if (!card?.fields[0]) throw new Error("expected a value");
  return card.fields[0].reading;
}

function fillOf(value: DataValue, limits: { min?: number; max?: number } = {}): number | null {
  const reading = readingOf(numberDisplay("bar", limits), value);
  return reading.kind === "bar" ? reading.fill : null;
}
function textOf(value?: DataValue): string | null {
  const reading = readingOf({ kind: "text" }, value);
  return reading.kind === "text" ? reading.text : null;
}
const readingText = (reading: Reading): string => ("text" in reading ? reading.text : "");
const column = (name: string, display: Column["display"]): Column => ({
  label: name,
  path: pathOf(name),
  display,
});
const listSetup = (changes: Partial<EntriesDisplay> = {}): CustomapiSetup =>
  valuesSetup([{ label: "Rooms", path: pathOf("rooms"), display: entriesDisplay(changes) }]);

const listOf = (changes: Partial<EntriesDisplay>, data: DataValue): EntriesReading => {
  const reading = bodyOf(listSetup(changes), data).cards[0]?.fields[0]?.reading;
  if (reading?.kind !== "entries") throw new Error("expected a list");
  return reading;
};

describe("buildBody: expressions", () => {
  const pattern = "Phase\\s+(\\w+)";

  it("shows the part of a text, and nothing known without a match", () => {
    const display = { kind: "text", pattern } as const;
    expect(readingOf(display, "Phase  Rinse, 12 min")).toEqual({ kind: "text", text: "Rinse" });
    expect(readingOf(display, "off")).toEqual(readingOf({ kind: "text" }));
    // Searched before the text is cut for the card.
    const long = `${"x".repeat(CUSTOMAPI_TEXT_MAX_LENGTH * 5)} Phase Rinse`;
    expect(readingOf(display, long)).toEqual({ kind: "text", text: "Rinse" });
  });

  it("compares the part with the good text", () => {
    const display = { kind: "status", good: "rinse", pattern } as const;
    const tones = ["Phase Rinse, 12 min", "Phase Spin", "off"].map((value) => readingOf(display, value));
    expect(tones).toMatchObject([{ tone: "good", text: "Rinse" }, { tone: "bad" }, { tone: "unknown" }]);
  });

  it("works for the names and the attributes of a list", () => {
    const name = { path: pathOf("id"), display: { kind: "text", pattern: "[^/]+$" } } as const;
    const columns = [column("state", { kind: "text", pattern })];
    const list = listOf({ name, columns }, { rooms: [{ id: "home/cellar", state: "Phase Spin" }] });
    expect(list.rows).toEqual([
      { name: { kind: "text", text: "cellar" }, cells: [{ kind: "text", text: "Spin" }] },
    ]);
  });
});

describe("buildBody: numbers", () => {
  it("writes a number with its unit and its level", () => {
    const display = numberDisplay("figure", {
      format: { type: "plain", unit: "kW", factor: 0.001, decimals: null },
      alert: { when: "above", warn: 2, critical: 5 },
    });
    expect(readingOf(display, 2840)).toEqual({ kind: "figure", text: "2.84", unit: "kW", level: "warn" });
    expect(readingOf(display, 5001)).toMatchObject({ level: "critical" });
  });

  it("fills a bar between its limits", () => {
    expect([fillOf(76), fillOf(-5), fillOf(500)]).toEqual([76, 0, 100]);
    expect(fillOf(20, { min: 10, max: 30 })).toBe(50);
    // Limits that leave no room between them.
    expect(fillOf(10, { min: 10, max: 10 })).toBe(0);
    expect(fillOf(11, { min: 10, max: 10 })).toBe(100);
    expect(fillOf(150, { min: 100 })).toBe(100);
    expect(fillOf(15, { min: 20, max: 10 })).toBe(0);
    expect(fillOf("much")).toBe(0);
  });

  it("tells when a value lies outside of its bar", () => {
    const bar = numberDisplay("bar", { min: 70, max: 90 });
    expect(beyondEnds([24.9], bar)).toEqual({ end: "low", limit: 70 });
    expect(beyondEnds([95], bar)).toEqual({ end: "high", limit: 90 });
    for (const value of [70, 80, 90, "much", undefined]) expect(beyondEnds([value], bar)).toBeNull();
    expect(beyondEnds([101], numberDisplay("bar"))).toEqual({ end: "high", limit: 100 });
    expect(beyondEnds([-1], numberDisplay("bar"))).toEqual({ end: "low", limit: 0 });
    // The limits are in the unit of the card.
    const format = { type: "plain", unit: "kW", factor: 0.001, decimals: null } as const;
    expect(beyondEnds([5000], numberDisplay("bar", { format }))).toBeNull();
    expect(beyondEnds([500], numberDisplay("figure"))).toBeNull();
    expect(beyondEnds(["x"], { kind: "text" })).toBeNull();
  });

  it("tells when all values of a list lie beyond a typed end", () => {
    // An end that is not typed follows the values.
    expect(beyondEnds([50, 500], numberDisplay("bar"), true)).toBeNull();
    expect(beyondEnds([50, 80, null], numberDisplay("bar", { min: 200 }), true)).toEqual({
      end: "low",
      limit: 200,
    });
    expect(beyondEnds([50, 80], numberDisplay("bar", { min: 60 }), true)).toBeNull();
    expect(beyondEnds([50, 80], numberDisplay("bar", { max: 60 }), true)).toBeNull();
    expect(beyondEnds([50, 80], numberDisplay("bar", { max: -5 }), true)).toEqual({ end: "high", limit: -5 });
    expect(beyondEnds([], numberDisplay("bar", { min: 200 }), true)).toBeNull();
  });

  it("tells when a value lies beyond a typed end of its axis", () => {
    expect(beyondEnds([20], numberDisplay("graph", { min: 100 }))).toEqual({ end: "low", limit: 100 });
    expect(beyondEnds([20], numberDisplay("graph", { max: 10 }))).toEqual({ end: "high", limit: 10 });
    expect(beyondEnds([2000], numberDisplay("graph"))).toBeNull();
    // The figure keeps the ends of its bar, but does not show them.
    expect(beyondEnds([20], numberDisplay("figure", { min: 100 }))).toBeNull();
    expect(beyondEnds([20], { kind: "text" })).toBeNull();
  });

  it("has its limits in the unit of the number", () => {
    const format = { type: "bytes", unit: "MB", perSecond: false } as const;
    const alert = { when: "above", warn: 500, critical: 900 } as const;
    const bar = numberDisplay("bar", { format, max: 1000, alert });
    expect(readingOf(bar, 600)).toMatchObject({
      kind: "bar",
      text: "600",
      unit: "MB",
      level: "warn",
      fill: 60,
    });
    expect(beyondEnds([1001], bar)).toEqual({ end: "high", limit: 1000 });
  });

  it("is as full in a ring and in blocks as in a bar", () => {
    const looks = (["bar", "segments", "ring"] as const).map((show) => readingOf(numberDisplay(show), 40));
    expect(looks).toMatchObject([
      { kind: "bar", fill: 40, look: "bar" },
      { kind: "bar", fill: 40, look: "segments" },
      { kind: "bar", fill: 40, look: "ring" },
    ]);
  });

  it("does not show a number beyond all bounds", () => {
    const format = { type: "plain", unit: "W", factor: 1e300, decimals: null } as const;
    expect(readingOf(numberDisplay("figure", { format }), 1e300)).toMatchObject({ text: "—", unit: "" });
  });
});

describe("buildBody: other values", () => {
  it.each<[DataValue | undefined, "good" | "bad" | "neutral", string]>([
    [true, "good", "good"],
    [false, "good", "bad"],
    [true, "bad", "bad"],
    [false, "bad", "good"],
    [true, "neutral", "on"],
    [false, "neutral", "off"],
    ["maybe", "good", "unknown"],
    [undefined, "neutral", "unknown"],
  ])("shows %j with the meaning %s as %s", (value, meaning, tone) => {
    expect(readingOf({ kind: "boolean", meaning }, value)).toEqual({ kind: "dot", tone, text: "" });
  });

  it("compares a status without regard to case", () => {
    const status: Display = { kind: "status", good: " Online" };
    expect(readingOf(status, "ONLINE")).toEqual({ kind: "dot", tone: "good", text: "ONLINE" });
    expect(readingOf(status, "offline")).toMatchObject({ tone: "bad" });
    expect(readingOf(status)).toMatchObject({ tone: "unknown" });
  });

  it("shows the number that stands for unknown as unknown", () => {
    const display = numberDisplay("bar", { unknown: -1, min: -10 });
    expect(readingOf(display, -1)).toMatchObject({ text: "—", fill: 0 });
    expect(readingOf(display, "-1.0")).toMatchObject({ text: "—" });
    expect(readingOf(display, 1)).toMatchObject({ text: "1" });
    // Neither is a value that is not there at all a 0.
    expect(readingOf(display)).toMatchObject({ text: "—", fill: 0 });
  });

  it("counts the entries of a list", () => {
    expect(readingOf({ kind: "count" }, [1, 2, 3])).toEqual({
      kind: "figure",
      text: "3",
      unit: "",
      level: "normal",
    });
    expect(readingOf({ kind: "count" }, null)).toMatchObject({ text: "0" });
    expect(readingOf({ kind: "count" })).toMatchObject({ text: "—" });
  });

  it("passes a time on", () => {
    expect(readingOf({ kind: "time", show: "date" }, "2026-12-25T12:00:00Z")).toMatchObject({ at: NOW });
    expect(readingOf({ kind: "time", show: "date" }, "soon")).toMatchObject({ at: null });
    for (const show of ["clock", "relative"] as const)
      expect(readingOf({ kind: "time", show }, "2026-12-25T12:00:00Z")).toMatchObject({ show, at: NOW });
  });

  it("writes a text in one line, cut without half a character", () => {
    expect(textOf(" a\n\u0007 b\t")).toBe("a b");
    expect(textOf("")).toBe("—");
    expect(textOf({ a: 1 })).toBe("—");
    expect(textOf("<img src=x>")).toBe("<img src=x>");
    const cut = textOf(`${"a".repeat(CUSTOMAPI_TEXT_MAX_LENGTH - 1)}😀`);
    expect(cut).toBe("a".repeat(CUSTOMAPI_TEXT_MAX_LENGTH - 1));
    expect(textOf("😀 on")).toBe("😀 on");
  });

  it("looks only at the start of a very long text", () => {
    expect(lineOf(`${" ".repeat(CUSTOMAPI_TEXT_MAX_LENGTH * 4)}x`)).toBe(lineOf(undefined));
  });
});

describe("buildBody: graphs", () => {
  const graph = numberDisplay("graph");
  const setup = valuesSetup([
    { label: "a", path: pathOf("power"), display: graph },
    { label: "b", path: pathOf("power"), display: graph },
    { label: "c", path: pathOf("load"), display: numberDisplay("figure") },
  ]);

  it("draws what was recorded, the newest value at the right end", () => {
    const history = new CustomapiHistory(INTERVAL);
    for (const [index, power] of [0, 50, 100].entries()) {
      recordGraphs(history, setup, { power, load: 1 }, NOW - (2 - index) * INTERVAL);
    }
    const [card] = bodyOf(setup, { power: 100, load: 1 }, history).cards;
    if (card === undefined) throw new Error("expected values");
    const [first, second, third] = card.fields.map(({ reading }) => reading);
    if (first?.kind !== "graph") throw new Error("expected a graph");
    expect(first).toEqual(second);
    expect(third?.kind).toBe("figure");
    expect(first.runs).toHaveLength(1);
    // Two of 120 intervals, on an axis from 0 to 100.
    expect(first.runs[0]).toEqual([
      [983, 0],
      [992, 500],
      [1000, 1000],
    ]);
    expect(first).toMatchObject({ axis: ["100", "50", "0"], span: "1 h" });
    expect(history.runs(JSON.stringify(pathOf("load")))).toEqual([]);
  });

  it("keeps points inside the graph whatever its limits are", () => {
    const history = new CustomapiHistory(INTERVAL);
    const limited = valuesSetup([
      { label: "a", path: pathOf("power"), display: numberDisplay("graph", { min: 10, max: 20 }) },
    ]);
    recordGraphs(history, limited, { power: 1e9 }, NOW - INTERVAL);
    recordGraphs(history, limited, { power: -1e9 }, NOW);
    expect(() => bodyOf(limited, { power: 1 }, history)).not.toThrow();
    recordGraphs(history, limited, { power: 12 }, NOW);
    const [card] = bodyOf(limited, { power: 1 }, history).cards;
    const reading = card?.fields[0]?.reading;
    expect(reading?.kind === "graph" && reading.runs.flat().map(([, y]) => y)).toEqual([1000, 0, 200]);
  });

  it("leaves out numbers beyond all bounds, which no axis could hold", () => {
    const history = new CustomapiHistory(INTERVAL);
    const format = { type: "plain", unit: "", factor: 10, decimals: null } as const;
    const large = valuesSetup([
      { label: "a", path: pathOf("power"), display: numberDisplay("graph", { format }) },
    ]);
    for (const [index, power] of [1e299, 1e308, -1e299].entries())
      recordGraphs(history, large, { power }, NOW - (2 - index) * INTERVAL);
    const [card] = bodyOf(large, { power: 1 }, history).cards;
    const reading = card?.fields[0]?.reading;
    if (reading?.kind !== "graph") throw new Error("expected a graph");
    expect(reading.runs.flat()).toHaveLength(2);
    expect(reading.runs.flat(2).every(Number.isFinite)).toBe(true);
    expect(reading.axis.join("")).not.toMatch(/NaN|∞/);
  });

  it("is empty before the first value and without one", () => {
    const history = new CustomapiHistory(INTERVAL);
    recordGraphs(history, setup, {}, NOW);
    const [card] = bodyOf(setup, {}, history).cards;
    expect(card?.fields[0]?.reading).toMatchObject({
      kind: "graph",
      runs: [],
      text: "—",
    });
  });
});

const fills = (some: DataValue[], filters: EntriesDisplay["filters"] = []) =>
  listOf({ columns: [column("v", numberDisplay("bar"))], filters }, { rooms: some }).rows.map(
    ({ cells }) => cells[0]?.kind === "bar" && cells[0].fill,
  );

describe("buildBody: lists", () => {
  it("has the name and the attributes of every entry", () => {
    const data = { rooms: [{ name: "Cellar", humidity: 71, open: true }, { humidity: "?" }] };
    const columns = [
      column("humidity", numberDisplay("bar", { max: 100, alert: { ...NO_ALERT, warn: 70 } })),
      column("open", { kind: "boolean", meaning: "neutral" }),
    ];
    expect(listOf({ columns }, data)).toMatchObject({
      show: "table",
      labels: ["humidity", "open"],
      total: 2,
      rows: [
        { name: { text: "Cellar" }, cells: [{ kind: "bar", fill: 71, level: "warn" }, { tone: "on" }] },
        { name: { text: "—" }, cells: [{ kind: "bar", text: "—" }, { tone: "unknown" }] },
      ],
    });
    expect(listOf({ show: "tiles" }, data)).toMatchObject({ show: "tiles", rows: [{ cells: [] }, {}] });
  });

  it("measures bars by all values of the list, also by those that are not shown", () => {
    const rooms = [
      { name: "a", v: 5 },
      { name: "b", v: 20 },
      { name: "c", v: -20 },
    ];
    expect(fills(rooms.slice(0, 2))).toEqual([25, 100]);
    expect(fills(rooms.slice(0, 2), [{ path: pathOf("v"), op: "below", value: "10" }])).toEqual([25]);
    expect(fills(rooms)).toEqual([62.5, 100, 0]);
    expect(fills([{ name: "a", v: 0 }])).toEqual([0]);
  });

  it("ends the bar of a percentage at 100 at least", () => {
    const format = { type: "plain", unit: " % ", factor: 1, decimals: null } as const;
    const percent = (values: number[], changes: Parameters<typeof numberDisplay>[1] = {}) =>
      listOf(
        { columns: [column("v", numberDisplay("bar", { format, ...changes }))] },
        { rooms: values.map((v, index) => ({ name: `${index}`, v })) },
      ).rows.map(({ cells }) => cells[0]?.kind === "bar" && cells[0].fill);
    expect(percent([61, 30.5])).toEqual([61, 30.5]);
    expect(percent([200, 50])).toEqual([100, 25]);
    expect(percent([-100, 0])).toEqual([0, 50]);
    expect(percent([40], { max: 80 })).toEqual([50]);
    expect(percent([0.61], { format: { ...format, factor: 100 } })).toEqual([61]);
    expect(percent([61], { format: { ...format, unit: "W" } })).toEqual([100]);
  });

  it("has no graphs in its rows", () => {
    const columns = [column("humidity", numberDisplay("graph"))];
    const data = { rooms: [{ name: "a", humidity: 5 }] };
    expect(listOf({ columns }, data).rows[0]?.cells[0]).toMatchObject({ kind: "bar", fill: 100 });
    const history = new CustomapiHistory(INTERVAL);
    recordGraphs(history, listSetup({ columns, number: numberDisplay("graph") }), data, NOW);
    expect(history.has(JSON.stringify(pathOf("rooms")))).toBe(false);
  });

  it("carries a limited number of rows but counts all", () => {
    const rooms = Array.from({ length: 5000 }, (_value, index) => ({ name: `${index}` }));
    const { rows, total } = listOf({}, { rooms });
    expect([rows.length, total]).toEqual([CUSTOMAPI_MAX_ROWS, 5000]);
  });

  it("tells an empty list from a missing one", () => {
    expect(listOf({}, { rooms: [] }).total).toBe(0);
    expect(listOf({}, {}).total).toBeNull();
    expect(listOf({}, {}).rows).toEqual([]);
  });
});

const field = (changes: Partial<EntriesDisplay>): CustomapiSetup["cards"][number]["fields"][number] => ({
  label: "",
  path: pathOf("rooms"),
  display: entriesDisplay({ show: "single", of: pathOf("mb"), ...changes }),
});

describe("buildBody: one number of a list", () => {
  const data = { rooms: [{ mb: 1 }, { mb: 3 }, { mb: 0 }] };
  const shown = (changes: Partial<EntriesDisplay>) =>
    bodyOf(valuesSetup([field(changes)]), data).cards[0]?.fields[0]?.reading;

  it("has a bar that moves with a negative factor", () => {
    const format = { type: "plain", unit: "", factor: -1, decimals: null } as const;
    const number = numberDisplay("bar", { format });
    expect(shown({ fn: "avg", number })).toMatchObject({ fill: 55.6 });
    expect(shown({ fn: "max", number })).toMatchObject({ text: "-3", fill: 0 });
  });

  it("is written like any other number, its bar measured by the list", () => {
    const format = { type: "plain", unit: "g", factor: 1000, decimals: null } as const;
    const number = numberDisplay("bar", { format });
    expect(shown({ fn: "max", number })).toMatchObject({ text: "3,000", unit: "g", fill: 100 });
    expect(shown({ fn: "min", number: { ...number, unknown: 0 } })).toMatchObject({
      text: "1,000",
      fill: 33.3,
    });
    expect(
      shown({ number: numberDisplay("bar"), filters: [{ path: pathOf("mb"), op: "above", value: "2" }] }),
    ).toMatchObject({ text: "1", fill: 33.3 });
  });

  it("ends the bar of a percentage at 100 at least, but not that of a count or a sum", () => {
    const format = { type: "plain", unit: "%", factor: 10, decimals: null } as const;
    const number = numberDisplay("bar", { format });
    for (const fn of ["max", "avg", "min"] as const) {
      expect(shown({ fn, number })).toMatchObject({ fill: { max: 30, avg: 13.3, min: 0 }[fn] });
    }
    expect(shown({ fn: "sum", number })).toMatchObject({ fill: 100 });
    expect(
      shown({ fn: "count", number: numberDisplay("bar", { format: { ...format, factor: 1 } }) }),
    ).toMatchObject({
      fill: 100,
    });
  });

  it("can be the number that stands for unknown in an entry", () => {
    const filters = [{ path: pathOf("mb"), op: "above", value: "9" } as const];
    expect(shown({ fn: "sum", filters, number: numberDisplay("figure", { unknown: 0 }) })).toMatchObject({
      text: "0",
    });
  });

  it("has a graph of its own for every calculation", () => {
    const history = new CustomapiHistory(INTERVAL);
    const number = numberDisplay("graph");
    const columns = [column("mb", numberDisplay("figure")), column("x", { kind: "text" })];
    const setup = valuesSetup([field({ fn: "max", number, columns }), field({ fn: "count", number })]);
    recordGraphs(history, setup, data, NOW - INTERVAL);
    recordGraphs(history, setup, data, NOW);
    const fields = bodyOf(setup, data, history).cards[0]?.fields ?? [];
    expect(
      fields.map(({ reading }) => reading.kind === "graph" && [reading.text, reading.runs.flat().length]),
    ).toEqual([
      ["3", 2],
      ["3", 2],
    ]);
    const other = valuesSetup([field({ fn: "min", number })]);
    seedGraphs(history, other, data, NOW);
    expect(bodyOf(other, data, history).cards[0]?.fields[0]?.reading).toMatchObject({ runs: [[[1000, 0]]] });
  });
});

const historySetup = (changes = {}): CustomapiSetup =>
  valuesSetup([{ label: "x", path: pathOf("x"), display: numberDisplay("history", changes) }]);
// What is drawn after some answers, an interval apart.
const drawn = (setup: CustomapiSetup, answers: DataValue[]): Reading | undefined => {
  const history = new CustomapiHistory(INTERVAL);
  answers.forEach((x, index) =>
    recordGraphs(history, setup, { x }, NOW - (answers.length - 1 - index) * INTERVAL),
  );
  return bodyOf(setup, { x: answers.at(-1) ?? null }, history).cards[0]?.fields[0]?.reading;
};
const marksOf = (reading: Reading | undefined): unknown[] => {
  if (reading?.kind !== "history" && reading?.kind !== "states") throw new Error("expected a history");
  return reading.track.points.map(([, height, mark]) => [height, mark]);
};
const bottomOf = (changes: object, answers: number[]): string | undefined => {
  const reading = drawn(historySetup(changes), answers);
  return reading?.kind === "history" || reading?.kind === "graph" ? reading.axis[2] : undefined;
};
const stateSetup = (display: Display): CustomapiSetup =>
  valuesSetup([{ label: "x", path: pathOf("x"), display }]);
const doorSetup = (meaning: "good" | "bad"): CustomapiSetup =>
  valuesSetup([{ label: "x", path: pathOf("x"), display: { kind: "boolean", meaning, history: true } }]);

const chartList = (some: DataValue[], changes: Partial<NumberDisplay> = {}): EntriesReading =>
  listOf(
    {
      show: "chart",
      columns: [column("on", { kind: "text" }), column("v", numberDisplay("figure", changes))],
    },
    { rooms: some },
  );
/**
 * The axis and the heights of the columns.
 * @param reading the list
 * @param shown how many have room
 * @returns the scale
 */
function scaleOf(reading: EntriesReading, shown = CUSTOMAPI_MAX_ROWS): ReturnType<typeof chartScale> {
  const { chart } = reading;
  if (chart === null) throw new Error("expected columns");
  return chartScale(chart, shown);
}
const axisOf = (v: number, changes: Partial<NumberDisplay> = {}): readonly string[] =>
  scaleOf(chartList([{ v }], changes)).axis;
const PERCENT = { type: "plain", unit: "%", factor: 1, decimals: null } as const;

describe("buildBody: a list as columns", () => {
  it("draws the first number of each entry, from 0 to the top of its axis", () => {
    const reading = chartList([{ on: "a", v: 5 }, { v: 10 }, {}], { alert: { ...NO_ALERT, warn: 8 } });
    expect(reading).toMatchObject({ show: "chart", chart: { cell: 1, numbers: [5, 10, null] } });
    expect(scaleOf(reading)).toEqual({ axis: ["10", "5", "0"], fills: [50, 100, 0] });
    expect(reading.rows[1]?.cells).toMatchObject([{ kind: "text" }, { text: "10", level: "warn" }]);
    expect(reading.rows[2]?.cells[1]).toMatchObject({ text: "—" });
  });

  it("keeps to typed ends, and lets a percentage end at 100", () => {
    expect(axisOf(5, { min: 4, max: 8 })).toEqual(["8", "6", "4"]);
    expect(axisOf(5, { format: PERCENT })[0]).toBe("100");
    expect(Number(axisOf(150, { format: PERCENT })[0])).toBeGreaterThan(100);
    expect(Number(axisOf(-5)[2])).toBeLessThan(0);
  });

  it("measures its axis only by the entries that have room", () => {
    const reading = chartList([{ v: 5 }, { v: 10 }, { v: 9000 }]);
    expect(scaleOf(reading, 2)).toEqual({ axis: ["10", "5", "0"], fills: [50, 100] });
    expect(scaleOf(reading).fills[1]).toBeLessThan(1);
  });

  it("has nothing to draw without a number and in another look", () => {
    const columns = [column("on", { kind: "text" })];
    expect(listOf({ show: "chart", columns }, { rooms: [{ on: "a" }] }).chart).toBeNull();
    expect(listOf({ columns: [column("v", numberDisplay("bar"))] }, { rooms: [{ v: 1 }] }).chart).toBeNull();
  });
});

const greenSetup = (more: { readonly withText?: true }): CustomapiSetup => {
  const colors = [{ text: "on", color: "green" as const }];
  return stateSetup({ kind: "colors", colors, other: "gray", history: true, ...more });
};

describe("buildBody: the history in cells", () => {
  it("has the height and the level of every number, from 0 on", () => {
    const reading = drawn(historySetup({ alert: { ...NO_ALERT, warn: 95 } }), [90, 95, null, 100]);
    expect(reading).toMatchObject({ text: "100", level: "warn", axis: ["100", "50", "0"], span: "1 h" });
    expect(reading).toMatchObject({ track: { end: NOW, spanMs: 120 * INTERVAL } });
    expect(marksOf(reading)).toEqual([
      [900, "normal"],
      [950, "warn"],
      [null, "unknown"],
      [1000, "warn"],
    ]);
  });

  it("goes below 0 only when it has to, and keeps to the ends that are typed", () => {
    expect(bottomOf({}, [990, 1000])).toBe("0");
    expect(bottomOf({ min: 980 }, [990, 1000])).toBe("980");
    expect(Number(bottomOf({}, [-5, 5]))).toBeLessThan(0);
    expect(Number(bottomOf({ max: 0 }, [5]))).toBeLessThan(0);
  });

  it("lets an area start at 0 like the bars, but not a line", () => {
    expect(drawn(historySetup({ show: "area" }), [990, 1000])).toMatchObject({ kind: "graph", filled: true });
    expect(bottomOf({ show: "area" }, [990, 1000])).toBe("0");
    expect(Number(bottomOf({ show: "area" }, [-5, 5]))).toBeLessThan(0);
    expect(drawn(historySetup({ show: "graph" }), [990, 1000])).toMatchObject({ filled: false });
    expect(Number(bottomOf({ show: "graph" }, [990, 1000]))).toBeGreaterThan(0);
  });

  it("remembers states, also the ones an expression finds", () => {
    const door = drawn(stateSetup({ kind: "boolean", meaning: "bad", history: true }), [
      false,
      true,
      null,
      false,
    ]);
    expect(door).toMatchObject({ kind: "states", tone: "good", text: "", span: "1 h" });
    expect(marksOf(door).map((point) => (point as unknown[])[1])).toEqual(["good", "bad", "unknown", "good"]);
    const washer = { kind: "status", good: "ok", pattern: "^\\w+", history: true } as const;
    expect(marksOf(drawn(stateSetup(washer), ["ok 1", "failed 2"]))).toEqual([
      [null, "good"],
      [null, "bad"],
    ]);
  });

  it("starts anew when a state is understood in another way", () => {
    const history = new CustomapiHistory(INTERVAL);
    recordGraphs(history, doorSetup("good"), { x: true }, NOW);
    expect(marksOf(bodyOf(doorSetup("bad"), { x: true }, history).cards[0]?.fields[0]?.reading)).toEqual([]);
  });

  it("keeps the states when only the text beside the dot is added", () => {
    const history = new CustomapiHistory(INTERVAL);
    recordGraphs(history, greenSetup({}), { x: "on" }, NOW);
    const [card] = bodyOf(greenSetup({ withText: true }), { x: "on" }, history).cards;
    expect(marksOf(card?.fields[0]?.reading)).toHaveLength(1);
  });

  it("is a bar and a dot in a list", () => {
    const columns = [
      column("v", numberDisplay("history")),
      column("v", numberDisplay("segments")),
      column("v", numberDisplay("ring")),
      column("on", { kind: "boolean", meaning: "good", history: true }),
    ];
    const { rows } = listOf({ columns }, { rooms: [{ v: 5, on: true }] });
    expect(rows[0]?.cells).toMatchObject([
      { kind: "bar", look: "bar" },
      { kind: "bar", look: "segments" },
      { kind: "bar", look: "bar" },
      { kind: "dot" },
    ]);
  });

  it("works for a number calculated from a list, and leaves out what is too old", () => {
    const setup = listSetup({ show: "single", fn: "count", number: numberDisplay("history") });
    const history = new CustomapiHistory(INTERVAL);
    recordGraphs(history, setup, { rooms: [1, 2] }, NOW - history.spanMs - 1);
    expect(marksOf(bodyOf(setup, { rooms: [1, 2] }, history).cards[0]?.fields[0]?.reading)).toEqual([]);
    recordGraphs(history, setup, { rooms: [1, 2] }, NOW);
    expect(marksOf(bodyOf(setup, { rooms: [1, 2] }, history).cards[0]?.fields[0]?.reading)).toHaveLength(1);
  });
});

describe("the graph after a pause", () => {
  it("leaves out points that are older than it covers, also for its axis", () => {
    const history = new CustomapiHistory(INTERVAL);
    const setup = valuesSetup([{ label: "x", path: pathOf("x"), display: numberDisplay("graph") }]);
    recordGraphs(history, setup, { x: 9000 }, NOW - history.spanMs - 1);
    // Nothing was asked for a long time since, so no later value has pushed the first one out.
    recordGraphs(history, setup, { x: 5 }, NOW - history.spanMs / 2);
    const [card] = bodyOf(setup, { x: 5 }, history).cards;
    const reading = card?.fields[0]?.reading;
    if (reading?.kind !== "graph") throw new Error("expected a graph");
    expect(reading.runs).toEqual([[[500, expect.any(Number)]]]);
    expect(reading.axis[0]).not.toContain(",");
  });
});

describe("the edges of the time a graph covers", () => {
  const span = new CustomapiHistory(INTERVAL).spanMs;

  it("still shows a point at its left edge, in a line and in cells", () => {
    for (const show of ["graph", "history"] as const) {
      const setup = valuesSetup([{ label: "x", path: pathOf("x"), display: numberDisplay(show) }]);
      const history = new CustomapiHistory(INTERVAL);
      recordGraphs(history, setup, { x: 1 }, NOW - span);
      recordGraphs(history, setup, { x: 2 }, NOW);
      const reading = bodyOf(setup, { x: 2 }, history).cards[0]?.fields[0]?.reading;
      if (reading?.kind === "graph") expect(reading.runs.map(([point]) => point?.[0])).toEqual([0, 1000]);
      else expect(marksOf(reading)).toHaveLength(2);
    }
  });
});

const cellAxisOf = (answers: DataValue[]): readonly string[] | null => {
  const reading = drawn(historySetup(), answers);
  return reading?.kind === "history" ? reading.axis : null;
};

describe("the cells of a number", () => {
  it("take no part of the axis from a value that is missing", () => {
    expect(cellAxisOf([-50, null, -40])).toEqual(cellAxisOf([-50, -40]));
  });

  it("are as high as their place between the typed ends", () => {
    expect(marksOf(drawn(historySetup({ min: 100, max: 200 }), [150]))).toEqual([[500, "normal"]]);
  });
});

describe("a state without a history", () => {
  const plain: Display = { kind: "boolean", meaning: "good" };

  it("is not recorded, so that a history starts empty", () => {
    const history = new CustomapiHistory(INTERVAL);
    recordGraphs(history, stateSetup(plain), { x: true }, NOW);
    const [card] = bodyOf(stateSetup({ ...plain, history: true }), { x: true }, history).cards;
    expect(marksOf(card?.fields[0]?.reading)).toEqual([]);
  });
});

describe("a list with a graph for its number", () => {
  it("records nothing while it shows its entries", () => {
    const number = numberDisplay("graph");
    const history = new CustomapiHistory(INTERVAL);
    recordGraphs(history, listSetup({ number }), { rooms: [{ mb: 1 }] }, NOW);
    const single = listSetup({ show: "single", number });
    const [card] = bodyOf(single, { rooms: [{ mb: 1 }] }, history).cards;
    expect(card?.fields[0]?.reading).toMatchObject({ kind: "graph", runs: [] });
  });
});

describe("a state without its text", () => {
  it("keeps the placeholder only where the text is shown", () => {
    const colors = { kind: "colors" as const, colors: [], other: "gray" as const };
    expect(readingOf({ kind: "status", good: "ok" })).toEqual({ kind: "dot", tone: "unknown", text: "—" });
    expect(readingOf(colors)).toEqual({ kind: "dot", tone: "unknown", text: "" });
    expect(readingOf({ ...colors, withText: true })).toEqual({ kind: "dot", tone: "unknown", text: "—" });
  });
});

describe("columns with a bar as their number", () => {
  it("write the number as a figure, since the column shows how much it is", () => {
    const reading = listOf(
      { show: "chart", columns: [column("v", numberDisplay("bar"))] },
      { rooms: [{ v: 5 }] },
    );
    expect(reading.rows[0]?.cells[0]).toEqual({ kind: "figure", text: "5", unit: "", level: "normal" });
  });
});

describe("the dot of a status", () => {
  it("is green when both texts differ in white space only", () => {
    const reading = readingOf({ kind: "status", good: "All  good " }, "All \n good");
    expect(reading.kind === "dot" && reading.tone).toBe("good");
  });
});

const pickedBy = (op: "past" | "above") =>
  entriesDisplay({ filters: [{ path: pathOf("at"), op, value: "1" }] });
const shownAs = (...displays: Display[]): CustomapiSetup =>
  valuesSetup(displays.map((display) => ({ label: "", path: pathOf("x"), display })));

describe("changesWithTime", () => {
  it("is true only for a list that picks its entries by the time", () => {
    expect(changesWithTime(shownAs({ kind: "text" }, pickedBy("past")))).toBe(true);
    expect(changesWithTime(shownAs({ kind: "text" }, pickedBy("above")))).toBe(false);
    expect(changesWithTime(shownAs({ kind: "text" }))).toBe(false);
  });
});

describe("hasPickedValues", () => {
  const values = valuesSetup([
    { label: "a", path: pathOf("a", "b"), display: { kind: "text" } },
    { label: "c", path: pathOf("c"), display: { kind: "text" } },
  ]);

  it.each<[DataValue, boolean]>([
    [{ a: { b: 1 } }, true],
    [{ c: null }, true],
    [{ a: null }, true],
    [{ a: [] }, true],
    [{ a: {} }, false],
    [{ error: "down" }, false],
    ["down", false],
    [[1], false],
  ])("finds something in %j: %s", (data, found) => {
    expect(hasPickedValues(values, data)).toBe(found);
  });

  it("goes by the list itself", () => {
    expect(hasPickedValues(listSetup(), { rooms: [] })).toBe(true);
    expect(hasPickedValues(listSetup(), { error: 1 })).toBe(false);
    const whole = valuesSetup([{ label: "", path: [], display: entriesDisplay() }]);
    expect(hasPickedValues(whole, [{ name: "a" }])).toBe(true);
    expect(hasPickedValues(whole, { error: 1 })).toBe(false);
    // An answer that is nothing but a value.
    const single = valuesSetup([{ label: "", path: [], display: { kind: "text" } }]);
    expect(hasPickedValues(single, 42)).toBe(true);
  });
});

const graphField = (name: string) => ({ label: name, path: pathOf(name), display: numberDisplay("graph") });

describe("seedGraphs", () => {
  it("gives only a graph without a value the one of the earlier answer", () => {
    const history = new CustomapiHistory(INTERVAL);
    recordGraphs(history, valuesSetup([graphField("a")]), { a: 1, b: 2 }, NOW - INTERVAL);
    seedGraphs(history, valuesSetup([graphField("a"), graphField("b")]), { a: 1, b: 2 }, NOW - INTERVAL);
    seedGraphs(history, valuesSetup([graphField("a"), graphField("b")]), { a: 1, b: 2 }, NOW);
    for (const [name, value] of [
      ["a", 1],
      ["b", 2],
    ] as const) {
      expect(history.runs(JSON.stringify(pathOf(name)))).toEqual([[{ at: NOW - INTERVAL, value }]]);
    }
  });
});

describe("buildBody: graphs of one list", () => {
  it("keeps apart what is calculated in another way", () => {
    const data = {
      rooms: [
        { mb: 1, x: 10 },
        { mb: 3, x: 20 },
      ],
    };
    const number = numberDisplay("graph", { min: 0, max: 40 });
    const sum = (changes: Partial<EntriesDisplay> = {}) => field({ fn: "sum", number, ...changes });
    const above = [{ path: pathOf("mb"), op: "above", value: "0" } as const];
    const setup = valuesSetup([
      sum(),
      sum({ filters: [{ path: pathOf("mb"), op: "above", value: "2" }] }),
      sum({ of: pathOf("x") }),
      sum({ number: { ...number, unknown: 3 } }),
      sum({ filters: above, columns: [column("mb", numberDisplay("figure"))] }),
      sum({ filters: above, columns: [column("mb", numberDisplay("figure", { unknown: 3 }))] }),
    ]);
    const history = new CustomapiHistory(INTERVAL);
    recordGraphs(history, setup, data, NOW);
    const heights = bodyOf(setup, data, history).cards[0]?.fields.map(
      ({ reading }) => reading.kind === "graph" && reading.runs[0]?.[0]?.[1],
    );
    expect(heights).toEqual([100, 75, 750, 25, 100, 25]);
  });
});

describe("a text as a coloured dot", () => {
  const LEVELS = {
    kind: "colors",
    colors: [
      { text: "", color: "blue" },
      { text: " Critical ", color: "red" },
      { text: "high", color: "orange" },
    ],
    other: "gray",
    pattern: "\\[\\w+\\] \\[(\\w+)\\]",
  } as const satisfies Display;

  it.each<[DataValue | undefined, string]>([
    ["[NEW] [CRITICAL] Some title", "red"],
    ["[NEW] [high] Some title", "orange"],
    ["[NEW] [low] Some title", "gray"],
    ["Some title", "unknown"],
    [undefined, "unknown"],
  ])("takes the colour of the part that was found in %j", (value, tone) => {
    expect(readingOf(LEVELS, value)).toEqual({ kind: "dot", tone, text: "" });
  });

  it("can have its text beside it", () => {
    const display = { ...LEVELS, withText: true } as const;
    expect(readingOf(display, "[NEW] [HIGH] x")).toEqual({ kind: "dot", tone: "orange", text: "HIGH" });
    expect(readingOf(display, "x")).toMatchObject({ tone: "unknown", text: readingText(readingOf(display)) });
  });

  it("stands in a list, where the name of an entry always has its text", () => {
    const rows = [{ name: "[A] [high] x", level: "[A] [critical] y" }];
    const changes = {
      name: { path: pathOf("name"), display: LEVELS },
      columns: [column("level", { ...LEVELS, history: true })],
    };
    expect(listOf(changes, { rooms: rows }).rows).toEqual([
      {
        name: { kind: "dot", tone: "orange", text: "high" },
        cells: [{ kind: "dot", tone: "red", text: "" }],
      },
    ]);
  });

  it("keeps its colours in the history", () => {
    const setup = valuesSetup([
      { label: "x", path: pathOf("x"), display: { ...LEVELS, pattern: undefined, history: true } },
    ]);
    const history = new CustomapiHistory(INTERVAL);
    recordGraphs(history, setup, { x: "high" }, NOW - INTERVAL);
    recordGraphs(history, setup, { x: "critical" }, NOW);
    const reading = bodyOf(setup, { x: "critical" }, history).cards[0]?.fields[0]?.reading;
    expect(reading).toMatchObject({ kind: "states", tone: "red" });
    if (reading?.kind !== "states") throw new Error("expected states");
    expect(reading.track.points.map(([, , mark]) => mark)).toEqual(["orange", "red"]);
  });
});
