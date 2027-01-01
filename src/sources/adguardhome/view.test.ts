import { describe, expect, it } from "vitest";
import { digitGroups } from "../../testUtils";
import { formatClock, PLACEHOLDER } from "../../sourcekit/format";
import type { StatusCard } from "./model";
import {
  buildGraphView,
  buildStatusView,
  formatLatency,
  formatMinutes,
  formatShare,
  periodText,
  protectionBadge,
  slotText,
} from "./view";

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 24, 12, 0, 0);

/**
 * A full card.
 * @param overrides the fields to replace
 * @returns the card
 */
function card(overrides: Partial<StatusCard> = {}): StatusCard {
  return {
    kind: "status",
    stale: false,
    protection: "enabled",
    pausedMinutes: null,
    period: { unit: "hours", count: 24 },
    total: 48_213,
    blocked: { count: 9_874, percent: 20.5 },
    threats: { count: 12, percent: 0 },
    adult: { count: 0, percent: 0 },
    averageMs: 18,
    graph: { endMs: NOW, total: [10, 40, 20, 0, 5], blocked: [1, 8, 2, 0, 0] },
    topBlocked: [{ label: "ads.example", count: 12_345_678 }],
    topQueried: [],
    topClients: [{ label: "Laptop", count: 1_842 }],
    topUpstreams: [
      { label: "dns.example", averageMs: 31 },
      { label: "192.0.2.53", averageMs: null },
    ],
    ...overrides,
  };
}

describe("small formatters", () => {
  it("write a share, a tiny one as less than the smallest, and none for no queries", () => {
    expect(digitGroups(formatShare({ count: 5, percent: 20.5 }))).toEqual(["20", "5"]);
    expect(digitGroups(formatShare({ count: 0, percent: 0 }))).toEqual(["0", "0"]);
    expect(formatShare({ count: 3, percent: 0 })).toMatch(/^<.*1/);
    expect(formatShare({ count: 0, percent: null })).toBe(PLACEHOLDER);
  });

  it("write a response time", () => {
    expect(digitGroups(formatLatency(18))).toEqual(["18"]);
    expect(formatLatency(0)).toMatch(/^<1/);
    expect(formatLatency(null)).toBe(PLACEHOLDER);
  });

  it("write a pause in minutes and a long one in hours", () => {
    expect(digitGroups(formatMinutes(99))).toEqual(["99"]);
    expect(digitGroups(formatMinutes(100))).toEqual(["2"]);
    expect(digitGroups(formatMinutes(1440))).toEqual(["24"]);
    expect(formatMinutes(2)).not.toBe(formatMinutes(120));
  });

  it("name the period with its unit", () => {
    expect(digitGroups(periodText({ unit: "hours", count: 24 }))).toEqual(["24"]);
    expect(periodText({ unit: "hours", count: 7 })).toMatch(/7 h$/);
    expect(periodText({ unit: "days", count: 7 })).toMatch(/7 d$/);
  });

  it("name an hour by its clock time and a day by its date in UTC", () => {
    expect(slotText(NOW, "hours")).toBe(formatClock(NOW));
    expect(digitGroups(slotText(Date.UTC(2026, 11, 3), "days"))).toEqual(["3"]);
  });
});

describe("protectionBadge", () => {
  it("has a state and a text of its own for every situation", () => {
    const badges = [
      protectionBadge("enabled", null),
      protectionBadge("disabled", 4),
      protectionBadge("disabled", null),
      protectionBadge("stopped", null),
      protectionBadge("unknown", null),
    ];
    expect(badges.map(({ state }) => state)).toEqual(["ok", "paused", "off", "off", "unknown"]);
    expect(new Set(badges.map(({ text }) => text)).size).toBe(5);
    expect(digitGroups(badges[1]?.text ?? "")).toEqual(["4"]);
  });
});

describe("buildGraphView", () => {
  const graph = { endMs: NOW, total: [10, 40, 20, 0, 5], blocked: [1, 8, 2, 0, 0] };

  it("names the time of the peak and the times at the quarters of the width", () => {
    const view = buildGraphView(graph, "hours");
    expect(view.peak?.index).toBe(1);
    expect(view.peakText).toContain(formatClock(NOW - 3 * HOUR));
    const hours = [4, 3, 2, 1].map((ago) => formatClock(NOW - ago * HOUR));
    expect(view.axis.slice(0, 4)).toEqual(hours);
    expect(view.axis).toHaveLength(5);
    expect(view.axis[4]).not.toMatch(/\d/);
  });

  it("counts in days for a long period", () => {
    const view = buildGraphView({ ...graph, endMs: Date.UTC(2026, 11, 24) }, "days");
    expect(view.axis.slice(0, 4).flatMap(digitGroups)).toEqual(["20", "21", "22", "23"]);
    expect(digitGroups(view.peakText)).toEqual(["21"]);
  });

  it("has no peak when nothing was queried", () => {
    const quiet = buildGraphView({ endMs: NOW, total: [0, 0], blocked: [0, 0] }, "hours");
    expect(quiet.peak).toBeNull();
    expect(quiet.peakText).toBe("");
  });
});

describe("buildStatusView", () => {
  it("writes the figures of the tiles", () => {
    const view = buildStatusView(card(), NOW);
    expect(digitGroups(view.total.valueText)).toEqual(["48", "213"]);
    expect(view.total.footText).toBe(periodText({ unit: "hours", count: 24 }));
    expect(digitGroups(view.blocked.valueText)).toEqual(["9", "874"]);
    expect(digitGroups(view.blocked.footText)).toEqual(["20", "5"]);
    expect(view.threats).toEqual({ valueText: "12", footText: formatShare({ count: 12, percent: 0 }) });
    expect(view.adult.valueText).toBe("0");
  });

  it("carries the badge, the times, the stale mark and the lists", () => {
    const view = buildStatusView(card({ stale: true }), NOW);
    expect(view.stale).toBe(true);
    expect(view.badge.state).toBe("ok");
    expect(view.clockText).toBe(formatClock(NOW));
    expect(digitGroups(view.averageText)).toEqual(["18"]);
    // A very long figure gets compact, so that it leaves room for the name.
    expect(view.topBlocked[0]?.label).toBe("ads.example");
    expect(digitGroups(view.topBlocked[0]?.valueText ?? "")).toEqual(["12", "3"]);
    expect(view.topQueried).toEqual([]);
    expect(digitGroups(view.topClients[0]?.valueText ?? "")).toEqual(["1", "842"]);
    expect(view.topUpstreams.map(({ valueText }) => valueText)).toEqual([
      formatLatency(31),
      formatLatency(null),
    ]);
  });

  it("builds the round view from the blocked share, counts and query history", () => {
    const round = buildStatusView(card(), NOW).round;
    expect(digitGroups(round.percentText)).toEqual(["20", "5"]);
    expect(digitGroups(round.countText)).toEqual(["9", "874", "48", "213"]);
    expect(round.rings).toHaveLength(2);
    expect(round.totalLine).not.toBe("");
    expect(round.blockedLine).not.toBe("");
    expect(round.state).toBe("ok");
  });

  it("keeps protection-off and unknown percentages visible and omits a missing graph", () => {
    const round = buildStatusView(
      card({
        total: 0,
        protection: "disabled",
        pausedMinutes: 12,
        blocked: { count: 0, percent: 0 },
        graph: null,
      }),
      NOW,
    ).round;
    expect(round.state).toBe("paused");
    expect(round.percentText).toBe("—");
    expect(round.rings).toHaveLength(1);
    expect(round.totalLine).toBe("");
  });

  it("has a graph only when the card has one", () => {
    expect(buildStatusView(card(), NOW).graph?.axis).toHaveLength(5);
    expect(buildStatusView(card({ graph: null }), NOW).graph).toBeNull();
  });
});

describe("the round view colours", () => {
  it("draws the blocked share and its graph line in one colour, all queries in another", () => {
    const round = buildStatusView(card(), NOW).round;
    expect(round.blockedColor).toMatch(/^var\(--[a-z-]+\)$/);
    expect(round.totalColor).toMatch(/^var\(--[a-z-]+\)$/);
    expect(round.totalColor).not.toBe(round.blockedColor);
    expect(round.rings[1]?.color).toBe(round.blockedColor);
  });
});
