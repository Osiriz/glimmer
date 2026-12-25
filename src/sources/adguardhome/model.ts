/**
 * AdGuard Home content source: the card the AdGuard Home template shows, the input rule for the
 * server address, and the mapping of the answers of the AdGuard Home API to the card.
 *
 * Everything here is free of Electron/DOM/network access so it is unit-tested in Node and shared
 * by the main process (builds the card) and the template page (renders it, type-only).
 *
 * The data comes from the web interface's own REST API (`<origin>/control/...`, HTTP Basic Auth
 * when a user is set up). The answers are validated leniently: only the totals of the statistics
 * are required, everything else may be missing and then shows a placeholder.
 */

import * as z from "zod";
import { MessageCardSchema } from "../../sourcekit/messageCard";
import { SERVER_URL_MAX_LENGTH, normalizeServerUrl } from "../../sourcekit/serverUrl";

/** Upper bound for the server address typed by the user. */
export const ADGUARDHOME_URL_MAX_LENGTH = SERVER_URL_MAX_LENGTH;

/** The most entries of every top list the card carries; the page shows as many as its size holds. */
export const ADGUARDHOME_TOP_COUNT = 30;

/** The most slots of the graph (AdGuard Home keeps up to 365 days; up to 7 days come in hours). */
export const ADGUARDHOME_MAX_SLOTS = 366;

/** The longest name in a list (a domain, a client or an upstream). */
const LABEL_MAX_LENGTH = 253;

/** The length of a slot of the graph. */
export const SLOT_MS = { hours: 3_600_000, days: 86_400_000 } as const;

/**
 * Reduce a server address typed by the user to its origin. The rules are the same as for the
 * Unraid server (http/https only, no credentials, path/query/fragment dropped, the scheme may be
 * omitted), so the address of the web interface can be pasted as it is. The client appends the
 * fixed `/control/...` paths itself, so a typed path can never send the login elsewhere.
 * @param input the text from the settings field
 * @returns the origin (`http://host[:port]`), or null when the input is not usable
 */
export function normalizeAdguardhomeUrl(input: string): string | null {
  return normalizeServerUrl(input);
}

/** Result of the main-process login store query (no secrets). */
export const AdguardhomeStatusSchema = z.object({
  hasKey: z.boolean(),
  encryptionAvailable: z.boolean(),
});
export type AdguardhomeStatus = z.infer<typeof AdguardhomeStatusSchema>;

const Count = z.number().int().min(0);
const Percent = z.number().min(0).max(100);

/** Whether AdGuard Home filters: on, off, off for a while, or its DNS server is not running. */
export const ProtectionSchema = z.enum(["enabled", "disabled", "stopped", "unknown"]);
export type Protection = z.infer<typeof ProtectionSchema>;

/** A figure with its share of all queries (null when nothing was queried). */
const ShareSchema = z.object({ count: Count, percent: Percent.nullable() });
export type Share = z.infer<typeof ShareSchema>;

/** One row of a top list: a domain or a client with its number of queries. */
const EntrySchema = z.object({ label: z.string().max(LABEL_MAX_LENGTH), count: Count });
export type AdguardhomeEntry = z.infer<typeof EntrySchema>;

/** One upstream server with its average response time in ms (null when it is not known). */
const UpstreamSchema = z.object({ label: z.string().max(LABEL_MAX_LENGTH), averageMs: Count.nullable() });
export type AdguardhomeUpstream = z.infer<typeof UpstreamSchema>;

/** The queries over time: one point per hour or day, oldest first; `endMs` is the start of the last slot (epoch ms). */
const GraphSchema = z.object({
  endMs: Count,
  total: z.array(Count).min(2).max(ADGUARDHOME_MAX_SLOTS),
  blocked: z.array(Count).min(2).max(ADGUARDHOME_MAX_SLOTS),
});
export type AdguardhomeGraph = z.infer<typeof GraphSchema>;

/**
 * The status card the template renders. The figures are those of AdGuard Home's own dashboard:
 * "blocked" counts what the filter lists blocked, threats and adult websites are counted apart.
 */
export const StatusCardSchema = z.object({
  kind: z.literal("status"),
  /** True when the latest refresh failed and the numbers may be outdated. */
  stale: z.boolean(),
  protection: ProtectionSchema,
  /** Whole minutes (rounded up) until a pause of the protection ends, null when none is running. */
  pausedMinutes: z.number().int().min(1).nullable(),
  /** The period of all figures: as many of these units up to now. */
  period: z.object({ unit: z.enum(["hours", "days"]), count: z.number().int().min(1) }),
  total: Count,
  blocked: ShareSchema,
  threats: ShareSchema,
  adult: ShareSchema,
  /** Average time to answer a query in whole ms, null when nothing was queried. */
  averageMs: Count.nullable(),
  graph: GraphSchema.nullable(),
  topBlocked: z.array(EntrySchema).max(ADGUARDHOME_TOP_COUNT),
  topQueried: z.array(EntrySchema).max(ADGUARDHOME_TOP_COUNT),
  topClients: z.array(EntrySchema).max(ADGUARDHOME_TOP_COUNT),
  topUpstreams: z.array(UpstreamSchema).max(ADGUARDHOME_TOP_COUNT),
});
export type StatusCard = z.infer<typeof StatusCardSchema>;

/** Everything the template can be asked to show. */
export const AdguardhomeCardSchema = z.discriminatedUnion("kind", [StatusCardSchema, MessageCardSchema]);
export type AdguardhomeCard = z.infer<typeof AdguardhomeCardSchema>;

// ---------------------------------------------------------------------------
// API answers and their mapping to the card
// ---------------------------------------------------------------------------

const Num = z.number().finite().min(0);

/** A top list of the API: objects with one name and its number each, highest first. */
const TopList = z.array(z.record(z.string().max(1024), Num)).catch([]);
type TopListAnswer = z.infer<typeof TopList>;

/** `GET /control/stats`: the only answer the card cannot do without. */
export const StatsResponseSchema = z.object({
  time_units: z.enum(["hours", "days"]),
  num_dns_queries: Num,
  num_blocked_filtering: Num,
  num_replaced_safebrowsing: Num.catch(0),
  num_replaced_parental: Num.catch(0),
  /** In seconds. */
  avg_processing_time: Num.nullable().catch(null),
  /** One number per hour or day, oldest first. */
  dns_queries: z.array(Num),
  blocked_filtering: z.array(Num).catch([]),
  top_queried_domains: TopList,
  top_blocked_domains: TopList,
  top_clients: TopList,
  top_upstreams_responses: TopList,
  /** In seconds. */
  top_upstreams_avg_time: TopList,
});
export type StatsResponse = z.infer<typeof StatsResponseSchema>;

/** `GET /control/stats/config`: whether AdGuard Home counts; switched off, its statistics keep the old figures. */
export const StatsConfigResponseSchema = z.object({ enabled: z.boolean() });
export type StatsConfigResponse = z.infer<typeof StatsConfigResponseSchema>;

/** `GET /control/status`: whether AdGuard Home protects. */
export const ProtectionResponseSchema = z.object({
  protection_enabled: z.boolean(),
  /** Milliseconds until a pause ends, 0 without one. */
  protection_disabled_duration: Num.catch(0),
  running: z.boolean().catch(true),
});
export type ProtectionResponse = z.infer<typeof ProtectionResponseSchema>;

/**
 * `POST /control/clients/search`: one object per asked client, keyed by the asked address. No client can fail the
 * answer: the place of a mismatch is logged, and it would name the address (`shapeCause`).
 */
export const ClientsResponseSchema = z.array(
  z.record(z.string(), z.object({ name: z.string().max(LABEL_MAX_LENGTH).catch("") }).catch({ name: "" })),
);
export type ClientsResponse = z.infer<typeof ClientsResponseSchema>;

/** What one refresh collected: the statistics and what else answered. */
export interface AdguardhomeData {
  /** When the statistics were read (epoch ms); their slots carry no times. */
  readonly readAt: number;
  readonly stats: StatsResponse;
  readonly config: StatsConfigResponse | null;
  readonly protection: ProtectionResponse | null;
  readonly clients: ClientsResponse | null;
}

/**
 * The entries of a top list as pairs.
 * @param list the list of the answer
 * @returns the first names with their numbers
 */
function topPairs(list: TopListAnswer): [string, number][] {
  return list.flatMap((entry) => Object.entries(entry)).slice(0, ADGUARDHOME_TOP_COUNT);
}

/**
 * The addresses of the clients the card shows, to ask for their names.
 * @param stats the statistics
 * @returns the addresses (or client IDs) in the order of the list
 */
export function topClientIds(stats: StatsResponse): string[] {
  return topPairs(stats.top_clients).map(([id]) => id);
}

/**
 * The entries of a top list as the card carries them.
 * @param list the list of the answer
 * @param names the names to show instead of what the list says
 * @returns the entries
 */
function entries(list: TopListAnswer, names: ReadonlyMap<string, string> = new Map()): AdguardhomeEntry[] {
  return topPairs(list).map(([name, count]) => ({
    label: (names.get(name) ?? name).slice(0, LABEL_MAX_LENGTH),
    count: Math.round(count),
  }));
}

/**
 * The names the user gave the clients in AdGuard Home (or it found out itself).
 * @param clients the answer, null when it failed
 * @returns the name per address; clients without a name are left out
 */
function clientNames(clients: ClientsResponse | null): Map<string, string> {
  const named = (clients ?? []).flatMap((entry) => Object.entries(entry));
  return new Map(named.filter(([, { name }]) => name !== "").map(([id, { name }]) => [id, name]));
}

/**
 * The part of an upstream address that tells it from the others: without its protocol, port and path.
 * @param address for example "https://dns.example:443/dns-query", "tls://dns.example" or "192.0.2.53:53"
 * @returns for example "dns.example"
 */
export function shortUpstream(address: string): string {
  const host = address.replace(/^[a-z\d]+:\/\//i, "").replace(/\/.*$/, "");
  // A port follows a name, an IPv4 address or the bracket of an IPv6 address; a bare IPv6 address has none.
  const short = host.replace(/^([^:]+|\[[^\]]*\]):\d+$/, "$1");
  return (short === "" ? address : short).slice(0, LABEL_MAX_LENGTH);
}

/**
 * Whole milliseconds of a time in seconds.
 * @param seconds the time
 * @returns the time in ms
 */
function milliseconds(seconds: number): number {
  return Math.round(seconds * 1000);
}

/**
 * The upstream servers with their response times.
 * @param stats the statistics
 * @returns the servers that answered the most queries first
 */
function upstreamEntries(stats: StatsResponse): AdguardhomeUpstream[] {
  const times = new Map(stats.top_upstreams_avg_time.flatMap((entry) => Object.entries(entry)));
  return topPairs(stats.top_upstreams_responses).map(([address]) => {
    const seconds = times.get(address);
    return { label: shortUpstream(address), averageMs: seconds === undefined ? null : milliseconds(seconds) };
  });
}

/**
 * A figure with its share of all queries, one decimal.
 * @param count the figure
 * @param total all queries
 * @returns the figure as the card carries it
 */
function share(count: number, total: number): Share {
  return {
    count: Math.round(count),
    percent: total > 0 ? Math.min(100, Math.round((count / total) * 1000) / 10) : null,
  };
}

/**
 * The queries over time as the card carries them.
 * @param stats the statistics
 * @param readAt when they were read (epoch ms)
 * @returns the graph, or null when there are fewer than two slots to draw
 */
function buildGraph(stats: StatsResponse, readAt: number): AdguardhomeGraph | null {
  const total = stats.dns_queries.slice(-ADGUARDHOME_MAX_SLOTS);
  if (total.length < 2) return null;
  // Both lists end with the current slot; a shorter one is aligned to its end.
  const missing = stats.dns_queries.length - stats.blocked_filtering.length;
  const offset = stats.dns_queries.length - total.length - missing;
  const slot = SLOT_MS[stats.time_units];
  return {
    // The hours and days of AdGuard Home are those of UTC.
    endMs: Math.floor(readAt / slot) * slot,
    total: total.map(Math.round),
    // Blocked is part of the total: never draw it above.
    blocked: total.map((all, index) =>
      Math.round(Math.min(stats.blocked_filtering[index + offset] ?? 0, all)),
    ),
  };
}

/**
 * Whether AdGuard Home protects, from its status answer.
 * @param answer the answer, null when it failed
 * @returns the state and the minutes until a pause ends
 */
function protectionState(
  answer: ProtectionResponse | null,
): Pick<StatusCard, "protection" | "pausedMinutes"> {
  if (answer === null) return { protection: "unknown", pausedMinutes: null };
  if (!answer.running) return { protection: "stopped", pausedMinutes: null };
  if (answer.protection_enabled) return { protection: "enabled", pausedMinutes: null };
  const pause = answer.protection_disabled_duration;
  return { protection: "disabled", pausedMinutes: pause > 0 ? Math.max(1, Math.ceil(pause / 60_000)) : null };
}

/**
 * Whether AdGuard Home keeps statistics. Switched off, it goes on answering with the figures from before; old
 * versions answer with empty lists.
 * @param data the answers of a refresh
 * @returns false when they are switched off
 */
export function hasStatistics(data: Pick<AdguardhomeData, "stats" | "config">): boolean {
  return data.config?.enabled !== false && data.stats.dns_queries.length > 0;
}

/**
 * Build the card from one refresh.
 * @param data the answers of the refresh
 * @param stale true when the latest refresh failed and these numbers are from an earlier one
 * @returns the validated-shape status card
 */
export function buildStatusCard(data: AdguardhomeData, stale: boolean): StatusCard {
  const { stats } = data;
  const total = stats.num_dns_queries;
  return {
    kind: "status",
    stale,
    ...protectionState(data.protection),
    period: { unit: stats.time_units, count: Math.max(1, stats.dns_queries.length) },
    total: Math.round(total),
    blocked: share(stats.num_blocked_filtering, total),
    threats: share(stats.num_replaced_safebrowsing, total),
    adult: share(stats.num_replaced_parental, total),
    averageMs:
      total > 0 && stats.avg_processing_time !== null ? milliseconds(stats.avg_processing_time) : null,
    graph: buildGraph(stats, data.readAt),
    topBlocked: entries(stats.top_blocked_domains),
    topQueried: entries(stats.top_queried_domains),
    topClients: entries(stats.top_clients, clientNames(data.clients)),
    topUpstreams: upstreamEntries(stats),
  };
}
