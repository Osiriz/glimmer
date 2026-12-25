import { describe, expect, it } from "vitest";
import type { CustomapiData, Reading } from "./model";
import { pageView, relativeText, valueView, withUnit } from "./view";

const NOW = Date.UTC(2026, 11, 25, 12);
const MINUTE = 60_000;
const figure = (text: string, unit = ""): Reading => ({ kind: "figure", text, unit, level: "warn" });

describe("withUnit", () => {
  it("puts a space before a unit, but not before % and °", () => {
    expect(withUnit("2.84", "kW")).toBe("2.84 kW");
    expect(withUnit("76", "%")).toBe("76%");
    expect(withUnit("21", "°C")).toBe("21°C");
    expect(withUnit("5", "")).toBe("5");
  });
});

describe("relativeText", () => {
  it.each([
    [0, "just now"],
    [-12 * MINUTE, "12 min ago"],
    [-3 * 60 * MINUTE, "3 h ago"],
    [-50 * 60 * MINUTE, "2 d ago"],
    [90 * MINUTE, "in 1 h"],
  ])("writes %j ms from now as %s", (distance, text) => {
    expect(relativeText(NOW + distance, NOW)).toBe(text);
  });
});

describe("valueView", () => {
  it("keeps the level, the bar and the dot", () => {
    expect(valueView(figure("5", "A"), NOW)).toMatchObject({ text: "5 A", level: "warn", fill: null });
    const bar: Reading = { kind: "bar", text: "76", unit: "%", level: "normal", fill: 76 };
    expect(valueView(bar, NOW)).toMatchObject({ text: "76%", fill: 76 });
    expect(valueView({ kind: "dot", tone: "bad", text: "" }, NOW)).toMatchObject({ dot: "bad", text: "" });
    expect(valueView({ kind: "text", text: "eco" }, NOW)).toMatchObject({ text: "eco", prose: true });
  });

  it("writes times and says when there is none", () => {
    const at = new Date(2026, 11, 25, 8, 5).getTime();
    expect(valueView({ kind: "time", show: "clock", at }, NOW).text).toBe("08:05");
    expect(valueView({ kind: "time", show: "date", at }, NOW).text).toBe("25 Dec 2026");
    expect(valueView({ kind: "time", show: "relative", at: NOW - MINUTE }, NOW).text).toBe("1 min ago");
    expect(valueView({ kind: "time", show: "clock", at: null }, NOW).text).toBe("—");
  });

  it("draws one line per run and a dot for a single point", () => {
    const graph: Reading = {
      kind: "graph",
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
    expect(valueView(graph, NOW).graph).toEqual({ line: "M0 1000L500 0M1000 750h0", axis: ["2", "1", "0"] });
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
    const reading: Reading = {
      kind: "graph",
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
    const [card] = pageView(data([{ type: "values", title: "Solar", fields }]), NOW).cards;
    expect(card?.type === "values" && card.fields.map(({ label }) => label)).toEqual([
      "Power · 1 h",
      "1 h",
      "Load",
    ]);
  });

  it("marks outdated values", () => {
    const cards: CustomapiData["cards"] = [{ type: "list", title: "", total: 0, rows: [] }];
    expect(pageView(data(cards), NOW).stale).toBe(false);
    expect(pageView(data(cards, true), NOW).badge).not.toBe(pageView(data(cards), NOW).badge);
  });

  it("knows a list with bars, one without values, an empty one and none", () => {
    const bar: Reading = { kind: "bar", text: "7", unit: "", level: "normal", fill: 7 };
    const { cards } = pageView(
      data([
        { type: "list", title: "a", total: 5, rows: [{ label: "x", reading: bar }] },
        { type: "list", title: "b", total: 1, rows: [{ label: "x", reading: null }] },
        { type: "list", title: "c", total: 0, rows: [] },
        { type: "list", title: "d", total: null, rows: [] },
      ]),
      NOW,
    );
    const lists = cards.flatMap((card) => (card.type === "list" ? [card] : []));
    expect(lists.map(({ bars }) => bars)).toEqual([true, false, false, false]);
    expect(lists.map(({ total }) => total)).toEqual([5, 1, 0, 0]);
    expect(lists[1]?.rows[0]?.text).toBe("");
    const notes = lists.map(({ note }) => note);
    expect(notes.slice(0, 2)).toEqual(["", ""]);
    expect(notes[2]).not.toBe("");
    expect(notes[3]).not.toBe(notes[2]);
  });
});
