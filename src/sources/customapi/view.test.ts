import { describe, expect, it } from "vitest";
import { PLAIN_FIGURE } from "./constants";
import type { CustomapiData, EntriesReading, HistoryTrack, ValueReading } from "./model";
import { pageView, valueView, withUnit } from "./view";

const NOW = Date.UTC(2026, 11, 25, 12);
const MINUTE = 60_000;
const figure = (text: string, unit = ""): ValueReading => ({ kind: "figure", text, unit, level: "warn" });

const list = (changes: Partial<EntriesReading>): EntriesReading => ({
  kind: "entries",
  show: "table",
  chart: null,
  labels: ["Load"],
  total: 5,
  rows: [{ name: { kind: "text", text: "Cellar" }, cells: [figure("7", "%")] }],
  ...changes,
});

describe("withUnit", () => {
  it("puts a space before a unit, but not before % and °", () => {
    expect(withUnit("2.84", "kW")).toBe("2.84 kW");
    expect(withUnit("76", "%")).toBe("76%");
    expect(withUnit("21", "°C")).toBe("21°C");
    expect(withUnit("5", "kW/°C")).toBe("5 kW/°C");
    expect(withUnit("5", "")).toBe("5");
  });
});

describe("valueView", () => {
  it("keeps the level, the bar and the dot", () => {
    expect(valueView(figure("5", "A"), NOW)).toMatchObject({ text: "5 A", level: "warn", visual: null });
    const bar = {
      kind: "bar",
      text: "76",
      unit: "%",
      level: "normal",
      fill: 76,
      look: "segments",
    } as const;
    expect(valueView(bar, NOW)).toMatchObject({
      text: "76%",
      visual: { form: "bar", fill: 76, segmented: true },
    });
    expect(valueView({ ...bar, look: "bar" }, NOW)).toMatchObject({ visual: { segmented: false } });
    // In a ring, a unit stands below its number, but a percent sign belongs to it.
    const ring = { ...bar, look: "ring" } as const;
    expect(valueView(ring, NOW).visual).toEqual({ form: "ring", fill: 76, lines: ["76%"] });
    expect(valueView({ ...ring, unit: "kWh" }, NOW).visual).toMatchObject({ lines: ["76", "kWh"] });
    expect(valueView({ ...ring, unit: "" }, NOW).visual).toMatchObject({ lines: ["76"] });
    expect(valueView({ kind: "dot", tone: "bad", text: "" }, NOW)).toMatchObject({ dot: "bad", text: "" });
    expect(valueView({ kind: "text", text: "eco" }, NOW)).toMatchObject({ text: "eco", prose: true });
  });

  it("writes times and says when there is none", () => {
    const at = new Date(2026, 11, 25, 8, 5).getTime();
    expect(valueView({ kind: "time", show: "clock", at }, NOW).text).toBe("08:05");
    expect(valueView({ kind: "time", show: "date", at }, NOW).text).toBe("25 Dec 2026");
    expect(valueView({ kind: "time", show: "relative", at: NOW - MINUTE }, NOW).text).toBe("1 min ago");
    expect(valueView({ kind: "time", show: "clock", at: null }, NOW)).toMatchObject({
      text: "—",
      level: "normal",
      prose: false,
    });
  });

  it("draws one line per run and a dot for a single point", () => {
    const graph: Extract<ValueReading, { kind: "graph" }> = {
      kind: "graph",
      filled: false,
      text: "1",
      unit: "",
      level: "normal",
      runs: [
        [
          [0, 0],
          [500, 1000],
        ],
        [[1000, 250]],
      ],
      axis: ["2", "1", "0"],
      span: "1 h",
    };
    expect(valueView(graph, NOW).visual).toEqual({
      form: "plot",
      line: "M0 1000L500 0M1000 750h0",
      area: "",
      axis: ["2", "1", "0"],
    });
    // The area reaches down to the edge of the view box.
    expect(valueView({ ...graph, filled: true }, NOW).visual).toMatchObject({
      line: "M0 1000L500 0M1000 750h0",
      area: "M0 1020L0 1000L500 0V1020Z",
    });
    // Each run has an area of its own.
    const two = [graph.runs[0]!, graph.runs[0]!];
    expect(valueView({ ...graph, runs: two, filled: true }, NOW).visual).toMatchObject({
      area: "M0 1020L0 1000L500 0V1020ZM0 1020L0 1000L500 0V1020Z",
    });
  });

  it("draws nothing beside a text with a dot", () => {
    expect(valueView({ kind: "dot", text: "on", tone: "good" }, NOW)).toMatchObject({
      dot: "good",
      visual: null,
    });
  });
});

describe("the history of a value", () => {
  const track: HistoryTrack = { points: [[NOW, null, "bad"]], end: NOW, spanMs: MINUTE, gapMs: 1 };

  it("is drawn beside a number and beside a state", () => {
    const axis: [string, string, string] = ["2", "1", "0"];
    const number: ValueReading = {
      kind: "history",
      text: "1",
      unit: "W",
      level: "warn",
      track,
      axis,
      span: "1 h",
    };
    expect(valueView(number, NOW)).toMatchObject({
      text: "1 W",
      level: "warn",
      visual: { form: "history", track, axis },
    });
    expect(valueView({ kind: "states", tone: "bad", text: "off", track, span: "1 h" }, NOW)).toMatchObject({
      text: "off",
      dot: "bad",
      visual: { form: "states", track },
    });
  });
});

const data = (cards: CustomapiData["cards"], stale = false): CustomapiData => ({
  kind: "data",
  title: "Home",
  stale,
  cards,
});

describe("pageView", () => {
  it("names the time of a graph beside its name", () => {
    const reading: ValueReading = {
      kind: "graph",
      filled: false,
      text: "1",
      unit: "",
      level: "normal",
      runs: [],
      axis: ["2", "1", "0"],
      span: "1 h",
    };
    const fields = [
      { label: "Power", reading },
      { label: "", reading },
      { label: "Load", reading: figure("1") },
    ];
    const [card] = pageView(data([{ title: "Solar", fields }]), NOW).cards;
    expect(card?.fields.map(({ label }) => label)).toEqual(["Power · 1 h", "1 h", "Load"]);
  });

  it("marks outdated values", () => {
    const cards: CustomapiData["cards"] = [{ title: "", fields: [{ label: "", reading: figure("1") }] }];
    expect(pageView(data(cards), NOW).stale).toBe(false);
    expect(pageView(data(cards, true), NOW).badge).not.toBe(pageView(data(cards), NOW).badge);
  });

  it("writes the names and the attributes of a list, and says when there is nothing", () => {
    const readings = [list({}), list({ total: 0, rows: [] }), list({ total: null, rows: [] })];
    const fields = readings.map((reading) => ({ label: "Rooms", reading }));
    const [card] = pageView(data([{ title: "", fields }]), NOW).cards;
    const [full, empty, none] = card?.fields.map(({ entries }) => entries) ?? [];
    expect(card?.fields[0]).toMatchObject({ label: "Rooms", text: "" });
    expect(full).toMatchObject({ show: "table", labels: ["Load"], total: 5, note: "" });
    expect(full?.rows).toMatchObject([{ name: "Cellar", cells: [{ text: "7%", level: "warn" }] }]);
    expect([empty?.total, none?.total]).toEqual([0, 0]);
    expect(empty?.note).not.toBe("");
    expect(none?.note).not.toBe("");
    expect(none?.note).not.toBe(empty?.note);
    // Columns without entries say the same as a table without entries, not that a number is missing.
    const columns = [list({ total: 0, rows: [] }), list({ total: null, rows: [] })].map((reading) => {
      const field = { label: "", reading: { ...reading, show: "chart" as const, chart: null } };
      return pageView(data([{ title: "", fields: [field] }]), NOW).cards[0]?.fields[0]?.entries?.note;
    });
    expect(columns).toEqual([empty?.note, none?.note]);
    const { format } = PLAIN_FIGURE;
    const chart = { cell: 0, numbers: [7], format, min: null, max: null } satisfies EntriesReading["chart"];
    const [drawn, nothing] = [chart, null].map((each) => {
      const field = { label: "", reading: list({ show: "chart", chart: each }) };
      return pageView(data([{ title: "", fields: [field] }]), NOW).cards[0]?.fields[0]?.entries;
    });
    expect(drawn?.note).toBe("");
    // Its entries take no room and are not counted as missing.
    expect(nothing).toMatchObject({ rows: [], total: 0, note: expect.stringMatching(/./) });
  });
});
