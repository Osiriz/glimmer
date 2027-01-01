import { describe, expect, it } from "vitest";
import { digitGroups } from "../../testUtils";
import { buildStatusCard, HistoryResponseSchema, SummaryResponseSchema } from "./model";
import type { PiholeGraph, StatusCard } from "./model";
import {
  blockingBadge,
  buildGraphView,
  buildStatusView,
  formatRate,
  formatShare,
  gravityAgeText,
} from "./view";
import { formatClock, PLACEHOLDER } from "../../sourcekit/format";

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

  it("marks the peak on its slot and names its time", () => {
    const view = buildGraphView(graph);
    expect(view.peak?.x).toBe(100);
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

  it("builds the round view from blocked share, counts and query history", () => {
    const round = buildStatusView(card(), NOW).round;
    expect(digitGroups(round.percentText)).toEqual(["24", "8"]);
    expect(digitGroups(round.countText)).toEqual(["10", "619", "42", "819"]);
    expect(round.rings).toHaveLength(2);
    expect(round).toMatchObject({ blockedColor: "var(--round-blocked)", totalColor: "var(--round-total)" });
    expect(round.totalLine).not.toBe("");
    expect(round.blockedLine).not.toBe("");
    expect(round.state).toBe("ok");
  });

  it("shows an unknown share rather than a zero percent before the first query", () => {
    const round = buildStatusView(card({ total: 0, blocked: 0, percentBlocked: 0 }), NOW).round;
    expect(round.percentText).toBe("—");
  });

  it("keeps disabled, stale and absent history visible in its round view", () => {
    const round = buildStatusView(
      card({ blocking: "disabled", disabledMinutes: 4, stale: true, graph: null }),
      NOW,
    ).round;
    expect(round.state).toBe("off");
    expect(round.stale).toBe(true);
    expect(round.rings).toHaveLength(2);
    expect(round).toMatchObject({ blockedColor: "var(--round-blocked)", totalColor: "var(--round-total)" });
    expect(round.totalLine).toBe("");
    expect(round.blockedLine).toBe("");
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
