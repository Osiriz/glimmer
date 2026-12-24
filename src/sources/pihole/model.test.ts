import { describe, expect, it } from "vitest";
import {
  BlockingResponseSchema,
  HistoryResponseSchema,
  PIHOLE_HISTORY_MAX_POINTS,
  PIHOLE_PASSWORD_PATTERN,
  PIHOLE_TOP_COUNT,
  PiholeCardSchema,
  PiholeStatusSchema,
  SummaryResponseSchema,
  TopClientsResponseSchema,
  TopDomainsResponseSchema,
  UpstreamsResponseSchema,
  buildStatusCard,
  normalizePiholeUrl,
} from "./model";
import { messageCard } from "../../sourcekit/messageCard";
import type { PiholeData } from "./model";

const NOW = Date.UTC(2026, 11, 10, 12, 0, 0);

const SUMMARY = SummaryResponseSchema.parse({
  queries: {
    total: 42819,
    blocked: 10619,
    percent_blocked: 24.80037,
    unique_domains: 4512,
    cached: 14645,
    frequency: 0.4956,
  },
  clients: { active: 14 },
  gravity: { domains_being_blocked: 184920, last_update: NOW / 1000 - 3 * 86_400 - 100 },
});

/**
 * The answers of one refresh; sections default to a plausible answer, null leaves one out.
 * @param overrides the sections to replace
 * @returns the answers
 */
function data(overrides: Partial<PiholeData> = {}): PiholeData {
  return {
    summary: SUMMARY,
    history: HistoryResponseSchema.parse({
      history: [
        { timestamp: 1_000_600, total: 30, blocked: 5 },
        { timestamp: 1_000_000, total: 10, blocked: 2 },
        { timestamp: 1_001_200, total: 20, blocked: 40 },
      ],
    }),
    topBlocked: TopDomainsResponseSchema.parse({
      domains: [
        { domain: "a.example", count: 5 },
        { domain: "b.example", count: 4 },
        { domain: "c.example", count: 3 },
        { domain: "d.example", count: 2 },
      ],
    }),
    topPermitted: TopDomainsResponseSchema.parse({ domains: [{ domain: "ok.example", count: 9 }] }),
    topClients: TopClientsResponseSchema.parse({
      clients: [
        { ip: "192.168.1.110", name: "macbook.lan", count: 100 },
        { ip: "192.168.1.111", name: null, count: 50 },
        { ip: "192.168.1.112", name: "", count: 25 },
      ],
    }),
    upstreams: UpstreamsResponseSchema.parse({
      upstreams: [
        { ip: null, name: "cache", port: -1, count: 900, statistics: { response: 0, variance: 0 } },
        { ip: "9.9.9.9", port: 53, count: 100, statistics: { response: 0.01 } },
        { ip: "1.1.1.1", port: 53, count: 300, statistics: { response: 0.02 } },
        { ip: "8.8.8.8", port: 53, count: 0, statistics: { response: 5 } },
      ],
    }),
    blocking: BlockingResponseSchema.parse({ blocking: "enabled", timer: null }),
    ...overrides,
  };
}

describe("normalizePiholeUrl", () => {
  it("reduces the address of the web interface to its origin", () => {
    expect(normalizePiholeUrl("http://192.168.1.53/admin/")).toBe("http://192.168.1.53");
    expect(normalizePiholeUrl(" pi.hole ")).toBe("http://pi.hole");
    expect(normalizePiholeUrl("https://pi.example:8443/admin")).toBe("https://pi.example:8443");
  });

  it("refuses unusable input", () => {
    for (const input of ["", "   ", "ftp://pi.hole", "http://user:pw@pi.hole", "http:/pi.hole", "http://"]) {
      expect(normalizePiholeUrl(input), input).toBeNull();
    }
  });
});

describe("PIHOLE_PASSWORD_PATTERN", () => {
  it("accepts any text without control characters, including spaces and umlauts", () => {
    for (const password of ["x", "pässwörd mit Leerzeichen", "+/=AbC123==", "x".repeat(256)]) {
      expect(PIHOLE_PASSWORD_PATTERN.test(password), password).toBe(true);
    }
  });

  it("refuses an empty, an oversized or a multi-line password", () => {
    for (const password of ["", "x".repeat(257), "a\nb", "a\tb", "a\u0000b"]) {
      expect(PIHOLE_PASSWORD_PATTERN.test(password)).toBe(false);
    }
  });
});

describe("PiholeStatusSchema", () => {
  it("is the shape of the key store status", () => {
    expect(PiholeStatusSchema.parse({ hasKey: true, encryptionAvailable: false })).toEqual({
      hasKey: true,
      encryptionAvailable: false,
    });
    expect(PiholeStatusSchema.safeParse({ hasKey: "yes" }).success).toBe(false);
  });
});

describe("the API answer schemas", () => {
  it("fill what the summary may lack, but not the figures it is about", () => {
    const minimal = SummaryResponseSchema.parse({
      queries: { total: 1, blocked: 0, percent_blocked: 0 },
    });
    expect(minimal.queries).toMatchObject({ unique_domains: 0, cached: 0, frequency: 0 });
    expect(minimal.clients).toBeNull();
    expect(minimal.gravity).toBeNull();
    expect(
      SummaryResponseSchema.safeParse({ queries: { total: -1, blocked: 0, percent_blocked: 0 } }).success,
    ).toBe(false);
    expect(
      SummaryResponseSchema.safeParse({ queries: { total: 1, blocked: 0, percent_blocked: 101 } }).success,
    ).toBe(false);
    expect(SummaryResponseSchema.safeParse({}).success).toBe(false);
  });

  it("tolerate missing names, response times and blocking details", () => {
    expect(
      TopClientsResponseSchema.parse({ clients: [{ ip: "1.2.3.4", count: 1 }] }).clients[0]?.name,
    ).toBeNull();
    expect(
      UpstreamsResponseSchema.parse({ upstreams: [{ port: 53, count: 2 }] }).upstreams[0]?.statistics
        .response,
    ).toBe(0);
    expect(BlockingResponseSchema.parse({ blocking: "paused" })).toEqual({
      blocking: "unknown",
      timer: null,
    });
    expect(BlockingResponseSchema.parse({ blocking: "disabled", timer: 90 }).timer).toBe(90);
  });

  it("refuse oversized names and negative counts", () => {
    expect(
      TopDomainsResponseSchema.safeParse({ domains: [{ domain: "x".repeat(254), count: 1 }] }).success,
    ).toBe(false);
    expect(TopDomainsResponseSchema.safeParse({ domains: [{ domain: "a", count: -1 }] }).success).toBe(false);
    expect(
      HistoryResponseSchema.safeParse({ history: [{ timestamp: 1, total: "x", blocked: 0 }] }).success,
    ).toBe(false);
  });
});

describe("buildStatusCard", () => {
  it("maps the answers to a card that passes its own schema", () => {
    const card = buildStatusCard(data(), false, NOW);
    expect(PiholeCardSchema.parse(card)).toEqual(card);
    expect(card).toMatchObject({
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
    });
  });

  it("weights the upstream response time by queries and skips the cache and unused servers", () => {
    // (100 * 10 ms + 300 * 20 ms) / 400 = 17.5 ms -> 18
    expect(buildStatusCard(data(), false, NOW).upstreamMs).toBe(18);
    expect(buildStatusCard(data({ upstreams: null }), false, NOW).upstreamMs).toBeNull();
    const cacheOnly = UpstreamsResponseSchema.parse({
      upstreams: [{ port: -1, count: 10, statistics: { response: 0 } }],
    });
    expect(buildStatusCard(data({ upstreams: cacheOnly }), false, NOW).upstreamMs).toBeNull();
  });

  it("sorts the history, keeps blocked below the total and reports the first and last slot", () => {
    const graph = buildStatusCard(data(), false, NOW).graph;
    expect(graph).toEqual({
      startMs: 1_000_000_000,
      endMs: 1_001_200_000,
      total: [10, 30, 20],
      blocked: [2, 5, 20],
    });
  });

  it("keeps only the newest history points and draws nothing from fewer than two", () => {
    const many = HistoryResponseSchema.parse({
      history: Array.from({ length: PIHOLE_HISTORY_MAX_POINTS + 10 }, (_unused, index) => ({
        timestamp: index * 600,
        total: index,
        blocked: 0,
      })),
    });
    const graph = buildStatusCard(data({ history: many }), false, NOW).graph;
    expect(graph?.total).toHaveLength(PIHOLE_HISTORY_MAX_POINTS);
    expect(graph?.total.at(-1)).toBe(PIHOLE_HISTORY_MAX_POINTS + 9);
    const one = HistoryResponseSchema.parse({ history: [{ timestamp: 1, total: 1, blocked: 0 }] });
    expect(buildStatusCard(data({ history: one }), false, NOW).graph).toBeNull();
    expect(buildStatusCard(data({ history: null }), false, NOW).graph).toBeNull();
  });

  it("limits the top lists and names a client by host name or else by address", () => {
    const card = buildStatusCard(data(), false, NOW);
    expect(card.topBlocked.map((entry) => entry.label)).toEqual([
      "a.example",
      "b.example",
      "c.example",
      "d.example",
    ]);
    expect(card.topPermitted).toEqual([{ label: "ok.example", count: 9 }]);
    expect(card.topClients.map((entry) => entry.label)).toEqual([
      "macbook.lan",
      "192.168.1.111",
      "192.168.1.112",
    ]);
  });

  it("leaves out what Pi-hole did not answer", () => {
    const summary = SummaryResponseSchema.parse({ queries: { total: 0, blocked: 0, percent_blocked: 0 } });
    const card = buildStatusCard(
      {
        summary,
        history: null,
        topBlocked: null,
        topPermitted: null,
        topClients: null,
        upstreams: null,
        blocking: null,
      },
      true,
      NOW,
    );
    expect(PiholeCardSchema.parse(card)).toEqual(card);
    expect(card).toMatchObject({
      stale: true,
      blocking: "unknown",
      cachedPercent: null,
      activeClients: null,
      domainsOnLists: null,
      gravityAgeDays: null,
      upstreamMs: null,
      graph: null,
      topBlocked: [],
      topPermitted: [],
      topClients: [],
    });
  });

  it("rounds a temporary disable up to whole minutes and drops it for a permanent one", () => {
    const timed = BlockingResponseSchema.parse({ blocking: "disabled", timer: 61 });
    expect(buildStatusCard(data({ blocking: timed }), false, NOW)).toMatchObject({
      blocking: "disabled",
      disabledMinutes: 2,
    });
    const tiny = BlockingResponseSchema.parse({ blocking: "disabled", timer: 0.2 });
    expect(buildStatusCard(data({ blocking: tiny }), false, NOW).disabledMinutes).toBe(1);
    const permanent = BlockingResponseSchema.parse({ blocking: "disabled", timer: null });
    expect(buildStatusCard(data({ blocking: permanent }), false, NOW).disabledMinutes).toBeNull();
    const enabled = BlockingResponseSchema.parse({ blocking: "enabled", timer: 30 });
    expect(buildStatusCard(data({ blocking: enabled }), false, NOW).disabledMinutes).toBeNull();
  });

  it("treats a gravity list that was never updated as unknown age and never reports a negative age", () => {
    const never = SummaryResponseSchema.parse({
      queries: { total: 1, blocked: 0, percent_blocked: 0 },
      gravity: { domains_being_blocked: 5, last_update: 0 },
    });
    expect(buildStatusCard(data({ summary: never }), false, NOW)).toMatchObject({
      domainsOnLists: 5,
      gravityAgeDays: null,
    });
    const future = SummaryResponseSchema.parse({
      queries: { total: 1, blocked: 0, percent_blocked: 0 },
      gravity: { domains_being_blocked: 5, last_update: NOW / 1000 + 5000 },
    });
    expect(buildStatusCard(data({ summary: future }), false, NOW).gravityAgeDays).toBe(0);
  });

  it("never reports more cache than queries", () => {
    const odd = SummaryResponseSchema.parse({
      queries: { total: 10, blocked: 0, percent_blocked: 0, cached: 50 },
    });
    expect(buildStatusCard(data({ summary: odd }), false, NOW).cachedPercent).toBe(100);
  });
});

describe("messageCard", () => {
  it("carries a stable reason code", () => {
    expect(messageCard("offline", "t", "d")).toEqual({
      kind: "message",
      reason: "offline",
      title: "t",
      detail: "d",
    });
    expect(PiholeCardSchema.parse(messageCard("unauthorized", "t", "d")).kind).toBe("message");
  });
});

describe("survivors of the mutation run: blocking states, short lists and the card schema", () => {
  it("keeps every blocking state Pi-hole can report and falls back to unknown for the rest", () => {
    for (const state of ["enabled", "disabled", "failed", "unknown"]) {
      expect(BlockingResponseSchema.parse({ blocking: state }).blocking, state).toBe(state);
    }
    expect(BlockingResponseSchema.parse({ blocking: "failed" }).timer).toBeNull();
    expect(BlockingResponseSchema.parse({ blocking: 5 }).blocking).toBe("unknown");
  });

  it("builds a card for a failed blocking state that passes its own schema", () => {
    const failed = BlockingResponseSchema.parse({ blocking: "failed", timer: null });
    const card = buildStatusCard(data({ blocking: failed }), false, NOW);
    expect(card.blocking).toBe("failed");
    expect(PiholeCardSchema.parse(card)).toEqual(card);
  });

  it("accepts a card with a running disable timer and refuses a zero timer", () => {
    const timed = BlockingResponseSchema.parse({ blocking: "disabled", timer: 600 });
    const card = buildStatusCard(data({ blocking: timed }), false, NOW);
    expect(card.disabledMinutes).toBe(10);
    expect(PiholeCardSchema.parse(card)).toEqual(card);
    expect(PiholeCardSchema.safeParse({ ...card, disabledMinutes: 0 }).success).toBe(false);
  });

  it("accepts top lists shorter than the limit and refuses longer ones", () => {
    const card = buildStatusCard(data(), false, NOW);
    const entry = { label: "x.example", count: 1 };
    const shorter = { ...card, topBlocked: [entry], topPermitted: [], topClients: [entry, entry] };
    expect(PiholeCardSchema.parse(shorter)).toEqual(shorter);
    for (const key of ["topBlocked", "topPermitted", "topClients"]) {
      const tooLong = { ...card, [key]: Array.from({ length: PIHOLE_TOP_COUNT + 1 }, () => entry) };
      expect(PiholeCardSchema.safeParse(tooLong).success, key).toBe(false);
    }
  });

  it("limits the top domain lists to their size", () => {
    const domains = TopDomainsResponseSchema.parse({
      domains: Array.from({ length: PIHOLE_TOP_COUNT + 2 }, (_unused, index) => ({
        domain: `${index + 1}.example`,
        count: 100 - index,
      })),
    });
    const card = buildStatusCard(data({ topBlocked: domains, topPermitted: domains }), false, NOW);
    expect(card.topBlocked).toHaveLength(PIHOLE_TOP_COUNT);
    expect(card.topPermitted.at(-1)?.label).toBe(`${PIHOLE_TOP_COUNT}.example`);
  });

  it("limits the top client list to its size", () => {
    const clients = TopClientsResponseSchema.parse({
      clients: Array.from({ length: PIHOLE_TOP_COUNT + 2 }, (_unused, index) => ({
        ip: `192.168.1.${index + 1}`,
        name: null,
        count: 100 - index,
      })),
    });
    const card = buildStatusCard(data({ topClients: clients }), false, NOW);
    expect(card.topClients.length).toBe(PIHOLE_TOP_COUNT);
    expect(card.topClients.at(-1)?.label).toBe(`192.168.1.${PIHOLE_TOP_COUNT}`);
  });

  it("counts an upstream on port 0 and ignores only the negative ports", () => {
    const upstreams = UpstreamsResponseSchema.parse({
      upstreams: [
        { port: -1, count: 900, statistics: { response: 0 } },
        { port: 0, count: 100, statistics: { response: 0.05 } },
      ],
    });
    expect(buildStatusCard(data({ upstreams }), false, NOW).upstreamMs).toBe(50);
  });
});
