import { describe, expect, it } from "vitest";
import {
  ADGUARDHOME_MAX_SLOTS,
  ADGUARDHOME_TOP_COUNT,
  AdguardhomeCardSchema,
  AdguardhomeStatusSchema,
  ClientsResponseSchema,
  ProtectionResponseSchema,
  StatsResponseSchema,
  buildStatusCard,
  hasStatistics,
  normalizeAdguardhomeUrl,
  shortUpstream,
  topClientIds,
} from "./model";
import type { AdguardhomeData, StatsResponse } from "./model";
import { messageCard } from "../../sourcekit/messageCard";

const HOUR = 3_600_000;
/** 25 minutes into an hour. */
const NOW = Date.UTC(2026, 11, 24, 12, 25, 0);

/** An answer as AdGuard Home writes it (fields the card does not use included). */
const STATS = {
  time_units: "hours",
  num_dns_queries: 200,
  num_blocked_filtering: 41,
  num_replaced_safebrowsing: 1,
  num_replaced_safesearch: 7,
  num_replaced_parental: 2,
  avg_processing_time: 0.01849,
  dns_queries: [80, 100, 20],
  blocked_filtering: [10, 30, 1],
  replaced_safebrowsing: [0, 1, 0],
  replaced_parental: [1, 1, 0],
  top_queried_domains: [{ "ok.example": 60 }, { "cdn.example": 40 }],
  top_blocked_domains: [{ "ads.example": 30 }],
  top_clients: [{ "192.0.2.17": 150 }, { "phone-id": 50 }],
  top_upstreams_responses: [{ "https://dns.example:443/dns-query": 100 }, { "192.0.2.53:53": 9 }],
  top_upstreams_avg_time: [{ "192.0.2.53:53": 0.0004 }, { "https://dns.example:443/dns-query": 0.0312 }],
};

/**
 * The statistics as the client hands them on.
 * @param overrides the fields to replace
 * @returns the validated answer
 */
const stats = (overrides: Record<string, unknown> = {}): StatsResponse =>
  StatsResponseSchema.parse({ ...STATS, ...overrides });

/**
 * The answers of one refresh.
 * @param overrides what to replace
 * @returns the answers
 */
const data = (overrides: Partial<AdguardhomeData> = {}): AdguardhomeData => ({
  readAt: NOW,
  stats: stats(),
  config: { enabled: true },
  protection: { protection_enabled: true, protection_disabled_duration: 0, running: true },
  clients: ClientsResponseSchema.parse([
    { "192.0.2.17": { name: "Laptop", ids: ["192.0.2.17"] } },
    { "phone-id": { name: "" } },
  ]),
  ...overrides,
});

describe("normalizeAdguardhomeUrl", () => {
  it("keeps the origin only and refuses what is no web address", () => {
    expect(normalizeAdguardhomeUrl(" 192.168.1.2:3000 ")).toBe("http://192.168.1.2:3000");
    expect(normalizeAdguardhomeUrl("https://dns.example/login.html?x=1#top")).toBe("https://dns.example");
    for (const input of ["", "ftp://dns.example", "http://user:pw@dns.example"]) {
      expect(normalizeAdguardhomeUrl(input), input).toBeNull();
    }
  });
});

describe("the answers of the API", () => {
  it("need the totals and the queries over time, nothing else", () => {
    const least = { time_units: "days", num_dns_queries: 1, num_blocked_filtering: 0, dns_queries: [1] };
    expect(StatsResponseSchema.parse(least)).toEqual({
      ...least,
      num_replaced_safebrowsing: 0,
      num_replaced_parental: 0,
      avg_processing_time: null,
      blocked_filtering: [],
      top_queried_domains: [],
      top_blocked_domains: [],
      top_clients: [],
      top_upstreams_responses: [],
      top_upstreams_avg_time: [],
    });
    for (const key of Object.keys(least)) {
      expect(StatsResponseSchema.safeParse({ ...least, [key]: undefined }).success, key).toBe(false);
    }
  });

  it("count a protection without details as running and not paused", () => {
    expect(ProtectionResponseSchema.parse({ protection_enabled: false })).toEqual({
      protection_enabled: false,
      protection_disabled_duration: 0,
      running: true,
    });
    expect(ProtectionResponseSchema.safeParse({}).success).toBe(false);
  });

  it("take a client whose name cannot be used as one without a name", () => {
    expect(ClientsResponseSchema.parse([{ a: { name: 5 } }])).toEqual([{ a: { name: "" } }]);
  });

  it("carry no secret in the status of the login store", () => {
    const status = AdguardhomeStatusSchema.parse({ hasKey: true, encryptionAvailable: true, login: "x" });
    expect(status).toEqual({ hasKey: true, encryptionAvailable: true });
  });
});

describe("shortUpstream", () => {
  it.each([
    ["https://dns.example:443/dns-query", "dns.example"],
    ["tls://dns.example", "dns.example"],
    ["192.0.2.53:53", "192.0.2.53"],
    ["192.0.2.53", "192.0.2.53"],
    ["quic://[2001:db8::1]:853", "[2001:db8::1]"],
    ["2001:db8::1", "2001:db8::1"],
    ["h3://dns.example/dns-query", "dns.example"],
    // The last part of a bare IPv6 address is no port.
    ["2001:db8:0:0:0:0:0:53", "2001:db8:0:0:0:0:0:53"],
    ["2001:4860::8888", "2001:4860::8888"],
    [`${"x".repeat(300)}:53`, "x".repeat(253)],
    ["https://", "https://"],
  ])("shortens %s to %s", (address, short) => {
    expect(shortUpstream(address)).toBe(short);
  });
});

/**
 * What a card says about the protection.
 * @param answer the status answer, null when it failed
 * @returns the state and the minutes of a pause
 */
function state(answer: Record<string, unknown> | null) {
  const protection = answer === null ? null : ProtectionResponseSchema.parse(answer);
  const { protection: shown, pausedMinutes } = buildStatusCard(data({ protection }), false);
  return [shown, pausedMinutes];
}

describe("buildStatusCard", () => {
  it.each([
    ["disabled", { protection_enabled: false }],
    ["disabled", { protection_enabled: false, protection_disabled_duration: 300_000 }],
    ["stopped", { protection_enabled: true, running: false }],
  ])("builds a valid card while the protection is %s", (shown, answer) => {
    const card = buildStatusCard(data({ protection: ProtectionResponseSchema.parse(answer) }), false);
    expect(AdguardhomeCardSchema.parse(card)).toMatchObject({ protection: shown });
  });

  it("builds a valid card from a full answer", () => {
    const card = buildStatusCard(data(), false);
    expect(AdguardhomeCardSchema.parse(card)).toEqual(card);
    expect(card).toEqual({
      kind: "status",
      stale: false,
      protection: "enabled",
      pausedMinutes: null,
      period: { unit: "hours", count: 3 },
      total: 200,
      blocked: { count: 41, percent: 20.5 },
      threats: { count: 1, percent: 0.5 },
      adult: { count: 2, percent: 1 },
      averageMs: 18,
      graph: { endMs: NOW - 25 * 60_000, total: [80, 100, 20], blocked: [10, 30, 1] },
      topBlocked: [{ label: "ads.example", count: 30 }],
      topQueried: [
        { label: "ok.example", count: 60 },
        { label: "cdn.example", count: 40 },
      ],
      // The name from AdGuard Home, else what the statistics say.
      topClients: [
        { label: "Laptop", count: 150 },
        { label: "phone-id", count: 50 },
      ],
      topUpstreams: [
        { label: "dns.example", averageMs: 31 },
        { label: "192.0.2.53", averageMs: 0 },
      ],
    });
    expect(buildStatusCard(data(), true).stale).toBe(true);
  });

  it("knows whether AdGuard Home protects, and rounds the rest of a pause up", () => {
    expect(state(null)).toEqual(["unknown", null]);
    expect(state({ protection_enabled: true })).toEqual(["enabled", null]);
    expect(state({ protection_enabled: false })).toEqual(["disabled", null]);
    const paused = (ms: number) => state({ protection_enabled: false, protection_disabled_duration: ms });
    expect(paused(1)).toEqual(["disabled", 1]);
    expect(paused(60_000)).toEqual(["disabled", 1]);
    expect(paused(60_001)).toEqual(["disabled", 2]);
    expect(state({ protection_enabled: true, running: false })).toEqual(["stopped", null]);
  });

  it("shows addresses when the names could not be asked for", () => {
    const labels = buildStatusCard(data({ clients: null }), false).topClients.map(({ label }) => label);
    expect(labels).toEqual(["192.0.2.17", "phone-id"]);
  });

  it("has no shares and no response time when nothing was queried", () => {
    const card = buildStatusCard(
      data({ stats: stats({ num_dns_queries: 0, num_blocked_filtering: 0, avg_processing_time: 0 }) }),
      false,
    );
    expect(card.blocked.percent).toBeNull();
    expect(card.averageMs).toBeNull();
    expect(
      buildStatusCard(data({ stats: stats({ avg_processing_time: null }) }), false).averageMs,
    ).toBeNull();
  });

  it("limits a share to 100 percent and the lists to what the card carries", () => {
    const many = Array.from({ length: 100 }, (_, i) => ({ [`d${i}.example`]: 100 - i }));
    const card = buildStatusCard(
      data({ stats: stats({ num_blocked_filtering: 900, top_blocked_domains: many }) }),
      false,
    );
    expect(card.blocked.percent).toBe(100);
    expect(card.topBlocked).toHaveLength(ADGUARDHOME_TOP_COUNT);
    expect(card.topBlocked[0]).toEqual({ label: "d0.example", count: 100 });
  });

  it("cuts a name that is longer than the card allows, and leaves an unknown response time out", () => {
    const card = buildStatusCard(
      data({
        stats: stats({ top_queried_domains: [{ ["x".repeat(300)]: 1 }], top_upstreams_avg_time: [] }),
      }),
      false,
    );
    expect(AdguardhomeCardSchema.safeParse(card).success).toBe(true);
    expect(card.topUpstreams.map(({ averageMs }) => averageMs)).toEqual([null, null]);
  });
});

/**
 * The graph of a card.
 * @param overrides the parts of the statistics that differ
 * @returns the graph, or null without one
 */
const graph = (overrides: Record<string, unknown>) =>
  buildStatusCard(data({ stats: stats(overrides) }), false).graph;

describe("the graph of the card", () => {
  it("needs two slots", () => {
    expect(graph({ dns_queries: [5] })).toBeNull();
    expect(graph({ dns_queries: [5, 6] })?.total).toEqual([5, 6]);
  });

  it("ends with the current hour or, for a long period, with the current day of UTC", () => {
    expect(graph({})?.endMs).toBe(NOW - (NOW % HOUR));
    expect(graph({ time_units: "days" })?.endMs).toBe(Date.UTC(2026, 11, 24));
  });

  it("never draws the blocked queries above all queries, and aligns a shorter list to its end", () => {
    expect(graph({ blocked_filtering: [90, 1, 1] })?.blocked).toEqual([80, 1, 1]);
    expect(graph({ blocked_filtering: [30, 2] })?.blocked).toEqual([0, 30, 2]);
    expect(graph({ blocked_filtering: [] })?.blocked).toEqual([0, 0, 0]);
  });

  it("keeps the latest slots of a list that is too long", () => {
    const long = Array.from({ length: ADGUARDHOME_MAX_SLOTS + 5 }, (_, i) => i);
    const built = graph({ time_units: "days", dns_queries: long, blocked_filtering: long });
    expect(built?.total).toHaveLength(ADGUARDHOME_MAX_SLOTS);
    expect(built?.total.at(0)).toBe(5);
    expect(built?.blocked).toEqual(built?.total);
  });
});

describe("the statistics", () => {
  it("are off when AdGuard Home says so, although it still answers with old figures", () => {
    expect(hasStatistics(data())).toBe(true);
    expect(hasStatistics(data({ config: null }))).toBe(true);
    expect(hasStatistics(data({ config: { enabled: false } }))).toBe(false);
  });

  it("are off when an old version answers without a single slot", () => {
    const off = stats({ time_units: "days", dns_queries: [] });
    expect(hasStatistics(data({ stats: off }))).toBe(false);
    // Still a valid card, whoever builds it.
    expect(AdguardhomeCardSchema.safeParse(buildStatusCard(data({ stats: off }), false)).success).toBe(true);
  });

  it("name the clients to ask for in their order, no more than the card shows", () => {
    expect(topClientIds(stats())).toEqual(["192.0.2.17", "phone-id"]);
    const many = Array.from({ length: 100 }, (_, i) => ({ [`c${i}`]: 1 }));
    expect(topClientIds(stats({ top_clients: many }))).toHaveLength(ADGUARDHOME_TOP_COUNT);
  });
});

describe("AdguardhomeCardSchema", () => {
  it("accepts a message card", () => {
    expect(AdguardhomeCardSchema.safeParse(messageCard("offline", "a", "b")).success).toBe(true);
  });
});
