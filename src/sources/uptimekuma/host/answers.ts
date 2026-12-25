/**
 * The two answers of a status page of Uptime Kuma and what the card makes of them.
 *
 * The schemas take only what is needed (the address of a monitor is dropped at once) and are lenient inside: a broken
 * monitor or check costs only itself, never the whole answer. The leading rule of the mapping: a monitor is never shown
 * as up when that is in doubt.
 */

import * as z from "zod";
import { UPTIMEKUMA_MAX_CHECKS, UPTIMEKUMA_MAX_MONITORS, UPTIMEKUMA_NAME_MAX_LENGTH } from "../model";
import type { Check, Monitor, MonitorState, UptimekumaStatus } from "../model";

/** More monitors are not read: it bounds the work for an answer that is not from a real status page. */
export const MAX_READ_MONITORS = 1000;
/** A monitor is not called silent earlier than this, however often it is checked. */
export const MIN_SILENCE_MS = 300_000;
/** The rhythm of a monitor is read from this many of its latest gaps, so that a changed interval counts soon. */
const RHYTHM_GAPS = 5;
/** Uptime Kuma answers from its cache for this long, so its latest check may be older by as much. */
export const CACHE_MS = 60_000;

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

/** A monitor as the status page lists it. */
export interface PageMonitor {
  readonly id: number;
  readonly name: string;
}

/** A check with its time. */
export interface TimedCheck extends Check {
  /** When it was made, in ms since the epoch; null when the answer does not say. */
  readonly at: number | null;
}

/** What Uptime Kuma knows about the checks of one monitor. */
export interface MonitorChecks {
  /** Oldest first. */
  readonly checks: readonly TimedCheck[];
  /** The share of the last 24 hours it was up (0 to 1). */
  readonly uptime: number | null;
}

/** The checks of all monitors by the id of the monitor. */
export type ChecksById = ReadonlyMap<number, MonitorChecks>;

/** Everything a card is made of. */
export interface StatusPageData {
  readonly monitors: readonly PageMonitor[];
  readonly checks: ChecksById;
}

/** What Uptime Kuma calls the states. */
const STATES: ReadonlyMap<unknown, MonitorState> = new Map([
  [0, "down"],
  [1, "up"],
  [2, "pending"],
  [3, "maintenance"],
]);

/**
 * A name as the card can show it: one line, without characters that hide or reorder the text around it.
 * @param raw the name in the answer
 * @param id the id of the monitor, which names one without a name
 * @returns the name
 */
function cleanName(raw: string, id: number): string {
  const text = raw
    .replace(/\s+/g, " ")
    .replace(/[\p{Cc}\p{Bidi_Control}]/gu, "")
    .trim();
  // \p{Cs} is half a surrogate pair: the cut may leave one at the end.
  const name = text
    .slice(0, UPTIMEKUMA_NAME_MAX_LENGTH)
    .replace(/\p{Cs}/gu, "")
    .trim();
  return name === "" ? `Monitor ${id}` : name;
}

/**
 * When a check was made.
 * @param text the time in UTC without a zone, `2026-01-31 12:00:00.000`
 * @returns milliseconds since the epoch, null when it cannot be read
 */
function checkTime(text: string): number | null {
  const [, day, time] = /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d(?:\.\d{1,9})?)Z?$/.exec(text) ?? [];
  const at = Date.parse(`${day}T${time}Z`);
  return Number.isNaN(at) ? null : at;
}

/**
 * A response time in whole milliseconds.
 * @param ping the value in the answer
 * @returns the rounded value, null when it is none
 */
function wholePing(ping: number | null): number | null {
  if (ping === null || ping < 0) return null;
  const rounded = Math.round(ping);
  return Number.isSafeInteger(rounded) ? rounded : null;
}

const PageMonitorSchema = z.object({ id: z.number().int().positive(), name: z.string().catch("") });
const GroupSchema = z.object({ monitorList: z.array(PageMonitorSchema.nullable().catch(null)).catch([]) });

/** `GET /api/status-page/<slug>`: the monitors in the order of the page, each once. */
export const PageResponseSchema = z
  .object({ publicGroupList: z.array(GroupSchema.catch({ monitorList: [] })) })
  .transform(({ publicGroupList }): readonly PageMonitor[] => {
    const monitors = new Map<number, PageMonitor>();
    for (const entry of publicGroupList.flatMap(({ monitorList }) => monitorList)) {
      if (monitors.size === MAX_READ_MONITORS) break;
      if (entry === null || monitors.has(entry.id)) continue;
      monitors.set(entry.id, { id: entry.id, name: cleanName(entry.name, entry.id) });
    }
    return [...monitors.values()];
  });

// A check that cannot be read stays in the list: without it, an older one would pass as the latest.
const CheckListSchema = z
  .array(
    z
      .object({
        status: z.unknown(),
        time: z.string().catch(""),
        ping: z.number().nullable().catch(null),
      })
      .catch({ status: null, time: "", ping: null })
      .transform(({ status, time, ping }): TimedCheck => ({
        state: STATES.get(status) ?? "unknown",
        pingMs: wholePing(ping),
        at: checkTime(time),
      })),
  )
  .catch([]);
const UptimeSchema = z.number().nullable().catch(null);

/**
 * `GET /api/status-page/heartbeat/<slug>`: the checks by monitor. The lists are read by hand and not with `z.record`:
 * its errors would carry the keys of the answer into the log.
 */
export const HeartbeatResponseSchema = z
  .object({ heartbeatList: z.looseObject({}), uptimeList: z.looseObject({}).catch({}) })
  .transform(({ heartbeatList, uptimeList }): ChecksById => {
    const ids = Object.keys(heartbeatList).filter((key) => /^[1-9]\d{0,14}$/.test(key));
    return new Map(
      ids.slice(0, MAX_READ_MONITORS).map((id) => [
        Number(id),
        {
          checks: CheckListSchema.parse(heartbeatList[id]),
          uptime: UptimeSchema.parse(uptimeList[`${id}_24`]),
        },
      ]),
    );
  });

/**
 * A percentage with two decimals. Only a full 100 is shown as such: 99.996 stays below it.
 * @param value the exact percentage
 * @returns the rounded percentage, from 0 to 100
 */
function percent(value: number): number {
  if (value >= 100) return 100;
  return Math.min(Math.max(Math.round(value * 100) / 100, 0), 99.99);
}

/**
 * The mean and the limits of the known values.
 * @param values the values, null for an unknown one
 * @returns the exact mean, the lowest and the highest value, null when none is known
 */
function summary(
  values: readonly (number | null)[],
): { readonly mean: number; readonly lowest: number; readonly highest: number } | null {
  const known = values.filter((value) => value !== null);
  if (known.length === 0) return null;
  return {
    mean: known.reduce((sum, value) => sum + value, 0) / known.length,
    lowest: Math.min(...known),
    highest: Math.max(...known),
  };
}

/**
 * The age from which the latest check of a monitor says nothing about now: it is paused, or Uptime Kuma hangs.
 * @param checks its checks
 * @returns the age in milliseconds
 */
function silentAfter(checks: readonly TimedCheck[]): number {
  const gaps = checks
    .map(({ at }, index) => {
      const before = checks[index - 1];
      // After a pending check comes a retry, which has an interval of its own.
      return before?.state === "pending" ? Number.NaN : (at ?? Number.NaN) - (before?.at ?? Number.NaN);
    })
    .filter((gap) => gap > 0)
    .slice(-RHYTHM_GAPS)
    .toSorted((a, b) => a - b);
  // Of two middle ones the shorter: in doubt a monitor counts as silent.
  const usual = gaps[Math.ceil(gaps.length / 2) - 1] ?? 0;
  return Math.max(MIN_SILENCE_MS, 3 * usual) + CACHE_MS;
}

/**
 * One monitor of the card.
 * @param name its name
 * @param known what is known about its checks
 * @param now the time of the server
 * @returns the monitor
 */
function toMonitor(name: string, known: MonitorChecks | undefined, now: number): Monitor {
  const checks = known?.checks ?? [];
  const latest = checks.at(-1);
  // A check in the future is one of a server whose clock was set back.
  const ageOf = (check: TimedCheck | undefined): number | null =>
    check === undefined || check.at === null ? null : Math.max(0, now - check.at);
  const age = ageOf(latest);
  const outdated = age === null || age > silentAfter(checks);
  const said = latest?.state ?? "unknown";
  // Maintenance is no promise that anything works, so it may stay.
  const state = outdated && said !== "maintenance" ? "unknown" : said;

  // The first check of the current state; for an unknown one the latest check, the last thing that is known.
  const first =
    state === "unknown" ? checks.length - 1 : checks.findLastIndex((check) => check.state !== state) + 1;
  const lasted = state === "up" ? null : ageOf(checks[first]);
  // Without a check in these 24 hours Uptime Kuma says 0, which would look like an outage.
  const uptime = age === null || age > DAY_MS ? null : (known?.uptime ?? null);
  return {
    name,
    state,
    uptime: uptime === null ? null : percent(uptime * 100),
    pingMs: latest?.pingMs ?? null,
    sinceMinutes: lasted === null ? null : Math.floor(lasted / MINUTE_MS),
    sinceAtLeast: lasted !== null && state !== "unknown" && first === 0,
    checks: checks
      .slice(-UPTIMEKUMA_MAX_CHECKS)
      .map((check) => ({ state: check.state, pingMs: check.pingMs })),
  };
}

/** The order of the list: what needs a look comes first. */
const ORDER: readonly MonitorState[] = ["down", "pending", "unknown", "maintenance", "up"];

/**
 * The status card of the answers.
 * @param data the monitors of the page and their checks
 * @param now the time of the server, in ms since the epoch
 * @param stale whether the latest refreshes failed
 * @returns the content of the card, null when the page has no monitors
 */
export function buildStatus(data: StatusPageData, now: number, stale: boolean): UptimekumaStatus | null {
  if (data.monitors.length === 0) return null;
  const monitors = data.monitors.map(({ id, name }) => toMonitor(name, data.checks.get(id), now));
  const inState = (state: MonitorState): Monitor[] => monitors.filter((monitor) => monitor.state === state);
  const up = inState("up");
  // Over all monitors, also those the list has no room for.
  const uptime = summary(monitors.map((monitor) => monitor.uptime));
  const ping = summary(up.map((monitor) => monitor.pingMs));
  return {
    kind: "status",
    stale,
    counts: {
      up: up.length,
      down: inState("down").length,
      pending: inState("pending").length,
      maintenance: inState("maintenance").length,
      unknown: inState("unknown").length,
    },
    uptime: uptime === null ? null : percent(uptime.mean),
    lowestUptime: uptime === null ? null : uptime.lowest,
    pingMs: ping === null ? null : Math.round(ping.mean),
    slowestPingMs: ping === null ? null : ping.highest,
    monitors: ORDER.flatMap(inState).slice(0, UPTIMEKUMA_MAX_MONITORS),
  };
}
