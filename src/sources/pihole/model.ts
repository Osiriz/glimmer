/**
 * Pi-hole content source: the card the Pi-hole template shows, the input rules for the server
 * address and the password, and the mapping of the Pi-hole v6 API answers to the card.
 *
 * Everything here is free of Electron/DOM/network access so it is unit-tested in Node and shared
 * by the main process (builds the card) and the template page (renders it, type-only).
 *
 * The data comes from the Pi-hole v6 REST API (`<origin>/api/...`): a session is opened with
 * `POST /api/auth` (the password or an application password) and its id travels in the
 * `X-FTL-SID` header. The answers are validated leniently: only the summary is required, every
 * other section may be missing and then shows a placeholder.
 */

import * as z from "zod";
import { MessageCardSchema } from "../../sourcekit/messageCard";
import { SERVER_URL_MAX_LENGTH, normalizeServerUrl } from "../../sourcekit/serverUrl";

/** Upper bound for the password typed by the user. */
export const PIHOLE_PASSWORD_MAX_LENGTH = 256;

/** Any visible text without control characters (a password may hold spaces and non-ASCII letters). */
export const PIHOLE_PASSWORD_PATTERN = /^\P{Cc}{1,256}$/u;

/** Upper bound for the server address typed by the user. */
export const PIHOLE_URL_MAX_LENGTH = SERVER_URL_MAX_LENGTH;

/** The most entries of every top list the card carries; the page shows as many as its size holds. */
export const PIHOLE_TOP_COUNT = 10;

/** The most history points the card carries (Pi-hole answers 145: 24 hours in 10 minute steps). */
export const PIHOLE_HISTORY_MAX_POINTS = 288;

const DAY_MS = 86_400_000;

/**
 * Reduce a server address typed by the user to its origin. The rules are the same as for the
 * Unraid server (http/https only, no credentials, path/query/fragment dropped, the scheme may
 * be omitted), so the address of the web interface (`http://pi.hole/admin/`) can be pasted as it is.
 * The client appends the fixed `/api/...` paths itself, so a typed path can never send the
 * password elsewhere.
 * @param input the text from the settings field
 * @returns the origin (`http://host[:port]`), or null when the input is not usable
 */
export function normalizePiholeUrl(input: string): string | null {
  return normalizeServerUrl(input);
}

/** Result of the main-process password store query (no secrets). */
export const PiholeStatusSchema = z.object({
  hasKey: z.boolean(),
  encryptionAvailable: z.boolean(),
});

const Count = z.number().int().min(0);
const Percent = z.number().min(0).max(100);

/** Whether the blocking is on, as Pi-hole reports it. */
export const PiholeBlockingSchema = z.enum(["enabled", "disabled", "failed", "unknown"]);
export type PiholeBlocking = z.infer<typeof PiholeBlockingSchema>;

/** One row of a top list: a domain or a client with its number of queries. */
const EntrySchema = z.object({ label: z.string().max(253), count: Count });
export type PiholeEntry = z.infer<typeof EntrySchema>;

/**
 * The queries over time: one point per history slot, oldest first. `startMs` and `endMs` are the
 * times of the first and the last slot (epoch ms), so the template can label its axis.
 */
const GraphSchema = z.object({
  startMs: z.number().int().min(0),
  endMs: z.number().int().min(0),
  total: z.array(Count).min(2).max(PIHOLE_HISTORY_MAX_POINTS),
  blocked: z.array(Count).min(2).max(PIHOLE_HISTORY_MAX_POINTS),
});
export type PiholeGraph = z.infer<typeof GraphSchema>;

/**
 * The status card the template renders. Sections that Pi-hole did not answer are null (or an
 * empty list) and the template shows a placeholder instead of a wrong number.
 *
 * Pi-hole counts the last 24 hours, not the calendar day. Values are rounded (one decimal for
 * the percentages) and the card carries no time that runs on, except the age of the gravity
 * list in whole days; the clock and the axis of the graph are written by the template.
 */
export const StatusCardSchema = z.object({
  kind: z.literal("status"),
  /** True when the latest refresh failed and the numbers may be outdated. */
  stale: z.boolean(),
  blocking: PiholeBlockingSchema,
  /** Whole minutes (rounded up) until a temporary disable ends, null when none is running. */
  disabledMinutes: z.number().int().min(1).nullable(),
  total: Count,
  blocked: Count,
  percentBlocked: Percent,
  uniqueDomains: Count,
  /** Share of the queries answered from the cache, null when there were no queries. */
  cachedPercent: Percent.nullable(),
  /** Average queries per second, one decimal. */
  queriesPerSecond: z.number().min(0),
  activeClients: Count.nullable(),
  /** Domains on the gravity (block) lists, null when unknown. */
  domainsOnLists: Count.nullable(),
  /** Whole days since the gravity lists were updated, null when unknown. */
  gravityAgeDays: Count.nullable(),
  /** Average response time of the upstream servers in ms, null when none was asked. */
  upstreamMs: Count.nullable(),
  graph: GraphSchema.nullable(),
  topBlocked: z.array(EntrySchema).max(PIHOLE_TOP_COUNT),
  topPermitted: z.array(EntrySchema).max(PIHOLE_TOP_COUNT),
  topClients: z.array(EntrySchema).max(PIHOLE_TOP_COUNT),
});
export type StatusCard = z.infer<typeof StatusCardSchema>;

/** Everything the template can be asked to show. */
export const PiholeCardSchema = z.discriminatedUnion("kind", [StatusCardSchema, MessageCardSchema]);
export type PiholeCard = z.infer<typeof PiholeCardSchema>;

// ---------------------------------------------------------------------------
// API answers and their mapping to the card
// ---------------------------------------------------------------------------

const Num = z.number().finite().min(0);

/** `GET /api/stats/summary`: the only answer the card cannot do without. */
export const SummaryResponseSchema = z.object({
  queries: z.object({
    total: Num,
    blocked: Num,
    percent_blocked: Percent,
    unique_domains: Num.catch(0),
    cached: Num.catch(0),
    frequency: Num.catch(0),
  }),
  clients: z.object({ active: Num }).nullable().catch(null),
  gravity: z
    .object({ domains_being_blocked: Num, last_update: Num.catch(0) })
    .nullable()
    .catch(null),
});
export type SummaryResponse = z.infer<typeof SummaryResponseSchema>;

/** `GET /api/history`: the queries over the last 24 hours. */
export const HistoryResponseSchema = z.object({
  history: z.array(z.object({ timestamp: Num, total: Num, blocked: Num })),
});
export type HistoryResponse = z.infer<typeof HistoryResponseSchema>;

/** `GET /api/stats/top_domains` (permitted or, with `blocked=true`, blocked domains). */
export const TopDomainsResponseSchema = z.object({
  domains: z.array(z.object({ domain: z.string().max(253), count: Num })),
});
export type TopDomainsResponse = z.infer<typeof TopDomainsResponseSchema>;

/** `GET /api/stats/top_clients`; the name is the host name when Pi-hole knows one. */
export const TopClientsResponseSchema = z.object({
  clients: z.array(
    z.object({
      ip: z.string().max(64),
      name: z.string().max(253).nullable().catch(null),
      count: Num,
    }),
  ),
});
export type TopClientsResponse = z.infer<typeof TopClientsResponseSchema>;

/** `GET /api/stats/upstreams`; entries with a negative port are the cache and the block lists. */
export const UpstreamsResponseSchema = z.object({
  upstreams: z.array(
    z.object({
      port: z.number(),
      count: Num,
      statistics: z.object({ response: Num }).catch({ response: 0 }),
    }),
  ),
});
export type UpstreamsResponse = z.infer<typeof UpstreamsResponseSchema>;

/** `GET /api/dns/blocking`. */
export const BlockingResponseSchema = z.object({
  blocking: PiholeBlockingSchema.catch("unknown"),
  timer: Num.nullable().catch(null),
});
export type BlockingResponse = z.infer<typeof BlockingResponseSchema>;

/** What one refresh collected: the summary and every section that answered. */
export interface PiholeData {
  readonly summary: SummaryResponse;
  readonly history: HistoryResponse | null;
  readonly topBlocked: TopDomainsResponse | null;
  readonly topPermitted: TopDomainsResponse | null;
  readonly topClients: TopClientsResponse | null;
  readonly upstreams: UpstreamsResponse | null;
  readonly blocking: BlockingResponse | null;
}

/**
 * Round to one decimal.
 * @param value the number
 * @returns the number with one decimal
 */
function oneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * The queries over time as the card carries them.
 * @param history the history answer, null when it failed
 * @returns the graph, or null when there are fewer than two points to draw
 */
function buildGraph(history: HistoryResponse | null): PiholeGraph | null {
  if (history === null) return null;
  const points = history.history
    .toSorted((a, b) => a.timestamp - b.timestamp)
    .slice(-PIHOLE_HISTORY_MAX_POINTS);
  const first = points[0];
  const last = points.at(-1);
  if (first === undefined || last === undefined || points.length < 2) return null;
  return {
    startMs: Math.round(first.timestamp * 1000),
    endMs: Math.round(last.timestamp * 1000),
    total: points.map((point) => Math.round(point.total)),
    // Blocked is part of the total: never draw it above.
    blocked: points.map((point) => Math.round(Math.min(point.blocked, point.total))),
  };
}

/**
 * The average response time of the real upstream servers, weighted by the queries each answered.
 * @param upstreams the upstreams answer, null when it failed
 * @returns whole milliseconds, null when no upstream answered a query
 */
function upstreamMilliseconds(upstreams: UpstreamsResponse | null): number | null {
  if (upstreams === null) return null;
  let queries = 0;
  let seconds = 0;
  for (const upstream of upstreams.upstreams) {
    // The cache and the block lists have a negative port and no response time.
    if (upstream.port < 0 || upstream.count <= 0) continue;
    queries += upstream.count;
    seconds += upstream.count * upstream.statistics.response;
  }
  return queries > 0 ? Math.round((seconds / queries) * 1000) : null;
}

/**
 * The top domains of an answer.
 * @param answer the answer, null when it failed
 * @returns the first entries, empty when there are none
 */
function domainEntries(answer: TopDomainsResponse | null): PiholeEntry[] {
  return (answer?.domains ?? [])
    .slice(0, PIHOLE_TOP_COUNT)
    .map((entry) => ({ label: entry.domain, count: Math.round(entry.count) }));
}

/**
 * The top clients of an answer, named by host name or else by address.
 * @param answer the answer, null when it failed
 * @returns the first entries, empty when there are none
 */
function clientEntries(answer: TopClientsResponse | null): PiholeEntry[] {
  return (answer?.clients ?? []).slice(0, PIHOLE_TOP_COUNT).map((entry) => ({
    label: entry.name !== null && entry.name !== "" ? entry.name : entry.ip,
    count: Math.round(entry.count),
  }));
}

/**
 * Build the card from one refresh.
 * @param data the answers of the refresh
 * @param stale true when the latest refresh failed and these numbers are from an earlier one
 * @param now the current time in epoch ms (age of the gravity lists)
 * @returns the validated-shape status card
 */
export function buildStatusCard(data: PiholeData, stale: boolean, now: number): StatusCard {
  const { queries, clients, gravity } = data.summary;
  const blocking = data.blocking?.blocking ?? "unknown";
  const timer = data.blocking?.timer ?? null;
  const updated = gravity !== null && gravity.last_update > 0 ? gravity.last_update * 1000 : null;
  return {
    kind: "status",
    stale,
    blocking,
    disabledMinutes: blocking === "disabled" && timer !== null ? Math.max(1, Math.ceil(timer / 60)) : null,
    total: Math.round(queries.total),
    blocked: Math.round(queries.blocked),
    percentBlocked: oneDecimal(queries.percent_blocked),
    uniqueDomains: Math.round(queries.unique_domains),
    cachedPercent:
      queries.total > 0 ? oneDecimal(Math.min(100, (queries.cached / queries.total) * 100)) : null,
    queriesPerSecond: oneDecimal(queries.frequency),
    activeClients: clients === null ? null : Math.round(clients.active),
    domainsOnLists: gravity === null ? null : Math.round(gravity.domains_being_blocked),
    gravityAgeDays: updated === null ? null : Math.max(0, Math.floor((now - updated) / DAY_MS)),
    upstreamMs: upstreamMilliseconds(data.upstreams),
    graph: buildGraph(data.history),
    topBlocked: domainEntries(data.topBlocked),
    topPermitted: domainEntries(data.topPermitted),
    topClients: clientEntries(data.topClients),
  };
}
