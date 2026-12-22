import { describe, expect, it } from "vitest";
import { digitGroups } from "../../testUtils";
import { buildStatusCard, HistoryResponseSchema, SummaryResponseSchema } from "./model";
import type { PiholeGraph, StatusCard } from "./model";
import {
  GRAPH_HEIGHT,
  GRAPH_WIDTH,
  blockingBadge,
  buildGraphView,
  buildStatusView,
  formatClock,
  formatRate,
  formatShare,
  gravityAgeText,
} from "./view";
import { PLACEHOLDER } from "../../sourcekit/format";

const NOW = Date.UTC(2026, 11, 10, 12, 0, 0);

/**
 * A full card.
 * @param overrides the fields to replace
 * @returns the card
 */
function card(overrides: Partial<StatusCard> = {}): StatusCard {
  return {
    kind: "status",
    stale: false,
    blocking: "enabled",
    disabledMinutes: null,
    total: 42819,
    blocked: 10619,
    percentBlocked: 24.8,
    uniqueDomains: 4512,
    cachedPercent: 34.2,
    queriesPerSecond: 0.5,
    activeClients: 14,
    domainsOnLists: 184920,
    gravityAgeDays: 3,
    upstreamMs: 11,
    graph: { startMs: NOW - 86_400_000, endMs: NOW, total: [10, 40, 20], blocked: [1, 8, 2] },
    topBlocked: [{ label: "ads.example", count: 1842 }],
    topPermitted: [],
    topClients: [{ label: "macbook.lan", count: 14210 }],
    ...overrides,
  };
}

/**
 * Read the numbers of a polyline/area string.
 * @param text the points, "x,y x,y" (an area may carry letters)
 * @returns the numbers in order
 */
function numbers(text: string): number[] {
  return (text.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
}

describe("formatClock", () => {
  it("is a 24 hour clock time", () => {
    expect(formatClock(NOW)).toMatch(/^\d\d:\d\d$/);
    expect(formatClock(NOW + 60_000)).not.toBe(formatClock(NOW));
  });
});

describe("small formatters", () => {
  it("write a share with one decimal and the placeholder for an unknown one", () => {
    expect(digitGroups(formatShare(24.8))).toEqual(["24", "8"]);
    expect(digitGroups(formatShare(100))).toEqual(["100", "0"]);
    expect(digitGroups(formatShare(null))).toEqual([]);
  });

  it("write the rate and the age of the lists", () => {
    expect(digitGroups(formatRate(0.5))).toEqual(["0", "5"]);
    expect(digitGroups(gravityAgeText(3))).toEqual(["3"]);
    expect(gravityAgeText(0)).not.toBe(gravityAgeText(1));
    expect(digitGroups(gravityAgeText(null))).toEqual([]);
  });
});

describe("blockingBadge", () => {
  it("maps every blocking state to a badge state", () => {
    expect(blockingBadge("enabled", null).state).toBe("ok");
    expect(blockingBadge("disabled", null).state).toBe("off");
    expect(blockingBadge("failed", null).state).toBe("failed");
    expect(blockingBadge("unknown", null).state).toBe("unknown");
  });

  it("names the minutes of a temporary disable", () => {
    expect(digitGroups(blockingBadge("disabled", 4).text)).toEqual(["4"]);
    expect(digitGroups(blockingBadge("disabled", null).text)).toEqual([]);
  });
});

describe("buildGraphView", () => {
  const graph: PiholeGraph = {
    startMs: NOW - 4 * 3_600_000,
    endMs: NOW,
    total: [10, 40, 20, 0],
    blocked: [1, 8, 2, 0],
  };

  it("spreads the points over the width and scales both lines to the highest total", () => {
    const view = buildGraphView(graph);
    const xs = numbers(view.totalLine).filter((_value, index) => index % 2 === 0);
    const ys = numbers(view.totalLine).filter((_value, index) => index % 2 === 1);
    expect(xs).toEqual([0, 100, 200, 300]);
    expect(xs.at(-1)).toBe(GRAPH_WIDTH);
    // The highest value is the highest point, zero is the lowest.
    expect(Math.min(...ys)).toBe(ys[1]);
    expect(Math.max(...ys)).toBe(ys[3]);
    expect(Math.max(...ys)).toBeLessThan(GRAPH_HEIGHT);
    // Blocked is part of the total, so its line never rises above the total's at the same slot.
    const blockedYs = numbers(view.blockedLine).filter((_value, index) => index % 2 === 1);
    for (const [index, y] of blockedYs.entries()) expect(y).toBeGreaterThanOrEqual(ys[index] ?? 0);
  });

  it("closes the areas on the floor of the graph", () => {
    const { totalArea } = buildGraphView(graph);
    expect(totalArea.startsWith(`M0,${GRAPH_HEIGHT} L`)).toBe(true);
    expect(totalArea.endsWith(`L${GRAPH_WIDTH},${GRAPH_HEIGHT} Z`)).toBe(true);
  });

  it("marks the peak on its slot and names its time", () => {
    const view = buildGraphView(graph);
    expect(view.peak?.x).toBe(100);
    expect(view.peak?.y).toBe(numbers(view.totalLine)[3]);
    expect(view.peakText).toContain(formatClock(graph.startMs + (graph.endMs - graph.startMs) / 3));
  });

  it("labels the axis with four clock times and Now", () => {
    const { axis } = buildGraphView(graph);
    expect(axis).toHaveLength(5);
    expect(axis[0]).toBe(formatClock(graph.startMs));
    expect(axis[2]).toBe(formatClock(graph.startMs + (graph.endMs - graph.startMs) / 2));
    for (const label of axis.slice(0, 4)) expect(label).toMatch(/^\d\d:\d\d$/);
    expect(axis[4]).not.toMatch(/\d/);
  });

  it("stays on the floor without a peak when nothing was queried", () => {
    const quiet = buildGraphView({ ...graph, total: [0, 0], blocked: [0, 0] });
    expect(quiet.peak).toBeNull();
    expect(quiet.peakText).toBe("");
    const ys = numbers(quiet.totalLine).filter((_value, index) => index % 2 === 1);
    expect(new Set(ys).size).toBe(1);
  });
});

describe("buildStatusView", () => {
  it("writes the figures of the tiles as numbers", () => {
    const view = buildStatusView(card(), NOW);
    expect(digitGroups(view.total.valueText)).toEqual(["42", "819"]);
    expect(digitGroups(view.total.footLeft)).toEqual(["14"]);
    expect(digitGroups(view.blocked.valueText)).toEqual(["10", "619"]);
    expect(digitGroups(view.percent.valueText)).toEqual(["24", "8"]);
    expect(digitGroups(view.percent.footLeft)).toEqual(["4", "512"]);
    expect(digitGroups(view.domains.valueText)).toEqual(["184", "920"]);
    expect(digitGroups(view.domains.footLeft)).toEqual(["3"]);
  });

  it("writes the DNS pill with the upstream time and the cache share", () => {
    expect(digitGroups(buildStatusView(card(), NOW).dnsText)).toEqual(["11", "34", "2"]);
    expect(
      digitGroups(buildStatusView(card({ upstreamMs: null, cachedPercent: null }), NOW).dnsText),
    ).toEqual([]);
  });

  it("shows a placeholder for what is unknown", () => {
    const view = buildStatusView(
      card({ activeClients: null, domainsOnLists: null, gravityAgeDays: null }),
      NOW,
    );
    expect(digitGroups(view.total.footLeft)).toEqual([]);
    expect(digitGroups(view.domains.valueText)).toEqual([]);
    expect(view.domains.footLeft).toBe(view.domains.valueText);
  });

  it("carries the rows of the lists, the badge, the clock and the stale mark", () => {
    const view = buildStatusView(card({ stale: true }), NOW);
    expect(view.stale).toBe(true);
    expect(view.badge.state).toBe("ok");
    expect(view.clockText).toBe(formatClock(NOW));
    expect(view.topBlocked.map((row) => row.label)).toEqual(["ads.example"]);
    expect(digitGroups(view.topBlocked[0]?.countText ?? "")).toEqual(["1", "842"]);
    expect(view.topPermitted).toEqual([]);
    expect(view.topClients[0]?.label).toBe("macbook.lan");
  });

  it("has no graph without history and builds one from a real card", () => {
    expect(buildStatusView(card({ graph: null }), NOW).graph).toBeNull();
    const built = buildStatusCard(
      {
        summary: SummaryResponseSchema.parse({ queries: { total: 3, blocked: 1, percent_blocked: 33.3 } }),
        history: HistoryResponseSchema.parse({
          history: [
            { timestamp: 100, total: 1, blocked: 0 },
            { timestamp: 700, total: 2, blocked: 1 },
          ],
        }),
        topBlocked: null,
        topPermitted: null,
        topClients: null,
        upstreams: null,
        blocking: null,
      },
      false,
      NOW,
    );
    expect(buildStatusView(built, NOW).graph?.axis).toHaveLength(5);
  });
});

/**
 * The points of a line as the segments of an area.
 * @param line the points, "x,y x,y"
 * @returns the points joined with " L"
 */
function joined(line: string): string {
  return line.split(" ").join(" L");
}

describe("survivors of the mutation run", () => {
  it("gives every badge a text, and a permanent disable a different one from a timed disable", () => {
    const states = ["enabled", "disabled", "failed", "unknown"] as const;
    for (const state of states) {
      expect(blockingBadge(state, null).text.trim(), state).not.toBe("");
    }
    const permanent = blockingBadge("disabled", null).text;
    expect(permanent).not.toContain("null");
    expect(permanent.length).toBeLessThan(blockingBadge("disabled", 4).text.length);
    expect(new Set(states.map((state) => blockingBadge(state, null).text)).size).toBe(4);
  });

  it("says 'today' for a fresh gravity list without a number", () => {
    expect(gravityAgeText(0).trim()).not.toBe("");
    expect(digitGroups(gravityAgeText(0))).toEqual([]);
    expect(digitGroups(gravityAgeText(12))).toEqual(["12"]);
  });

  it("puts the highest point near the top of the graph and zero near the floor", () => {
    const view = buildGraphView({
      startMs: NOW - 4 * 3_600_000,
      endMs: NOW,
      total: [0, 40, 20, 0],
      blocked: [0, 10, 5, 0],
    });
    const ys = numbers(view.totalLine).filter((_value, index) => index % 2 === 1);
    const [floorY = Number.NaN, peakY = Number.NaN, midY = Number.NaN] = ys;
    expect(peakY).toBeGreaterThan(0);
    expect(peakY).toBeLessThan(GRAPH_HEIGHT / 2);
    expect(floorY).toBeGreaterThan(GRAPH_HEIGHT / 2);
    expect(floorY).toBeLessThan(GRAPH_HEIGHT);
    expect(midY).toBeCloseTo((floorY + peakY) / 2, 1);
    // The blocked line shares the scale: a quarter of the total is a quarter of the way up.
    const blockedYs = numbers(view.blockedLine).filter((_value, index) => index % 2 === 1);
    expect(blockedYs[1]).toBeCloseTo(floorY - (floorY - peakY) / 4, 1);
  });

  it("joins the points of an area with line segments", () => {
    const view = buildGraphView({
      startMs: NOW - 4 * 3_600_000,
      endMs: NOW,
      total: [10, 40, 20, 0],
      blocked: [1, 8, 2, 0],
    });
    expect(view.totalArea).toBe(
      `M0,${GRAPH_HEIGHT} L${joined(view.totalLine)} L${GRAPH_WIDTH},${GRAPH_HEIGHT} Z`,
    );
    expect(view.blockedArea).toBe(
      `M0,${GRAPH_HEIGHT} L${joined(view.blockedLine)} L${GRAPH_WIDTH},${GRAPH_HEIGHT} Z`,
    );
  });

  it("labels the last axis entry with a text", () => {
    const view = buildGraphView({ startMs: NOW - 3_600_000, endMs: NOW, total: [1, 2], blocked: [0, 1] });
    expect(view.axis.at(-1)?.trim()).not.toBe("");
  });

  it("writes the placeholder, not the word null, for an unknown upstream time", () => {
    const text = buildStatusView(card({ upstreamMs: null }), NOW).dnsText;
    expect(text).toContain(PLACEHOLDER);
    expect(text).not.toContain("null");
  });

  it("fills the footers of the tiles that have one and leaves the others empty", () => {
    const view = buildStatusView(card(), NOW);
    expect(view.blocked.footLeft.trim()).not.toBe("");
    expect(view.blocked.footRight).toBe("");
    expect(view.percent.footRight).toBe("");
    expect(view.domains.footRight).toBe("");
    expect(view.total.footRight.trim()).not.toBe("");
  });
});
