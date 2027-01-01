import { describe, expect, it } from "vitest";
import { buildQueryGraph, GRAPH_HEIGHT, GRAPH_WIDTH } from "./queryGraph";
import { arcPath } from "./roundShapes";
import { buildRoundDnsView } from "./roundDns";

const base = {
  titleAccent: "Pi",
  titleRest: "-hole",
  percent: 20.5,
  percentText: "20.5%",
  blockedText: "9,874",
  totalText: "48,213",
  state: "ok" as const,
  stateText: "Active",
  stale: false,
  graph: buildQueryGraph([10, 40, 20], [1, 8, 2]),
  blockedColor: "blocked",
  totalColor: "total",
};

describe("buildRoundDnsView", () => {
  it("builds a share arc, count line, and graph at the approved round layout positions", () => {
    const view = buildRoundDnsView(base);
    expect(view.rings).toHaveLength(2);
    expect(view.rings[0]?.width).toBe(20);
    expect(view.rings[0]?.color).toBe("#ffffff24");
    expect(view.rings[1]?.color).toBe("blocked");
    expect(view.rings[1]?.d).toContain("A224 224");
    expect(view.countText).toBe("9,874 of 48,213");
    expect(view.totalLine).toMatch(/^M104 /);
    expect(view.totalLine).toContain("376 ");
    expect(view.totalArea).toMatch(/L376 382L104 382Z$/);
    expect(view.blockedArea).toContain("Z");
    expect(view.totalColor).toBe("total");
    expect(view.blockedColor).toBe("blocked");
  });

  it("clamps the share arc and shows only its track for zero or unknown shares", () => {
    expect(buildRoundDnsView({ ...base, percent: 150 }).rings[1]?.d).toBe(
      buildRoundDnsView({ ...base, percent: 100 }).rings[1]?.d,
    );
    expect(buildRoundDnsView({ ...base, percent: -1 }).rings).toHaveLength(1);
    expect(buildRoundDnsView({ ...base, percent: 0 }).rings).toHaveLength(1);
    const unknown = buildRoundDnsView({ ...base, percent: null, percentText: "—" });
    expect(unknown.rings).toHaveLength(1);
    expect(unknown.percentText).toBe("—");
  });

  it("replaces the blocked label with protection state and keeps stale state visible", () => {
    expect(buildRoundDnsView({ ...base, state: "off", stateText: "Protection off" }).stateText).toBe(
      "Protection off",
    );
    expect(buildRoundDnsView({ ...base, stale: true }).stateText).toBe("Stale");
    expect(
      buildRoundDnsView({ ...base, state: "paused", stateText: "Paused · 4 min", stale: true }).stateText,
    ).toBe("Paused · 4 min · stale");
  });

  it("ignores malformed graph points without losing the rest of the view", () => {
    const view = buildRoundDnsView({ ...base, graph: { totalLine: "bad,1 1,bad", blockedLine: "" } });
    expect(view.totalLine).toBe("");
    expect(view.blockedLine).toBe("");
    expect(view.totalArea).toBe("");
    expect(view.blockedArea).toBe("");
  });

  it("omits graph paths without history while preserving the rest of the view", () => {
    const view = buildRoundDnsView({ ...base, graph: null });
    expect(view.totalLine).toBe("");
    expect(view.totalArea).toBe("");
    expect(view.blockedLine).toBe("");
    expect(view.blockedArea).toBe("");
    expect(view.percentText).toBe("20.5%");
  });
});

/**
 * Where a point of the graph lies on the round card.
 * @param x the point across
 * @param y the point down
 * @returns the pair of the path
 */
function onCard(x: number, y: number): string {
  const px = Math.round((104 + (x / GRAPH_WIDTH) * 272) * 10) / 10;
  return `${px} ${Math.round((294 + (y / GRAPH_HEIGHT) * 88) * 10) / 10}`;
}

describe("the geometry of the round DNS card", () => {
  it("draws the track and the share arc over three quarters of the circle", () => {
    const { rings } = buildRoundDnsView({ ...base, percent: 50 });
    expect(rings[0]?.d).toBe(arcPath(224, 225, 495));
    expect(rings[1]?.d).toBe(arcPath(224, 225, 360));
  });

  it("maps the points of the graph into its box", () => {
    const view = buildRoundDnsView({ ...base, graph: { totalLine: " 0,0  50,13 ", blockedLine: "0,0" } });
    expect(view.totalLine).toBe(`M${onCard(0, 0)}L${onCard(50, 13)}`);
    expect(view.blockedArea).toBe(`${view.blockedLine}L376 382L104 382Z`);
  });

  it("names the blocked share instead of the state while the protection works", () => {
    for (const stale of [false, true]) {
      const text = buildRoundDnsView({ ...base, stale }).stateText;
      expect(text).not.toBe(base.stateText);
      expect(text).not.toBe("");
    }
    expect(buildRoundDnsView(base).stateText).not.toBe(buildRoundDnsView({ ...base, stale: true }).stateText);
  });
});
