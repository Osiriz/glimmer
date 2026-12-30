/** Builds the card from what the hub answered: only the cards of the layout, with rounded values. */

import { clampPercent } from "../../../sourcekit/format";
import { BESZEL_HISTORY_POINTS, BESZEL_VALUES_INTERVAL_MS } from "../intervals";
import type {
  BeszelCardId,
  BeszelContainer,
  BeszelCpu,
  BeszelDrive,
  BeszelGpu,
  BeszelInterface,
  BeszelNetwork,
  BeszelRings,
  BeszelRam,
  BeszelStatusCard,
  BeszelSystemRow,
  BeszelTemperature,
} from "../model";
import type { ContainerRecord, SmartRecord, Stats, StatsRecord, SystemDetail, SystemRecord } from "./answers";

/** What the hub answered for one server. */
export interface BeszelData {
  readonly system: SystemRecord;
  readonly systems: readonly SystemRecord[];
  readonly detail: SystemDetail;
}

/** More entries than the largest display has room for. */
const MAX_ROWS = 40;
const BYTES_PER_GB = 1024 ** 3;
const BYTES_PER_MB = 1024 ** 2;

const whole = (value: number): number => Math.round(value);
const tenth = (value: number): number => Math.round(value * 10) / 10;

/**
 * Apply a function to a known value.
 * @param value the value, null (or missing) when unknown
 * @param change the function
 * @returns the result, null when unknown
 */
function map(value: number | null | undefined, change: (value: number) => number): number | null {
  return value === null || value === undefined ? null : change(value);
}

const percentOf = (value: number | null | undefined): number | null =>
  map(value, (percent) => whole(clampPercent(percent)));

/**
 * The size of a part of the memory in GB.
 * @param bytes the size in bytes (0 or missing from an older agent)
 * @param gb the size in GB from an older agent
 * @returns the size, null when unknown
 */
function memoryGb(bytes: number | undefined, gb: number | null): number | null {
  return bytes ? tenth(bytes / BYTES_PER_GB) : map(gb, tenth);
}

/** The sensors that tell the temperature of the CPU, the best one first. */
const CPU_SENSORS = [/package/i, /tctl|tdie/i, /coretemp|k10temp|zenpower/i, /cpu/i];

/**
 * The temperature of the CPU.
 * @param sensors the temperature of every sensor
 * @returns the temperature in °C, null when no sensor belongs to the CPU
 */
export function cpuTemperature(sensors: Stats["t"]): number | null {
  for (const pattern of CPU_SENSORS) {
    const name = Object.keys(sensors).find((each) => pattern.test(each) && sensors[each] !== null);
    if (name !== undefined) return map(sensors[name], whole);
  }
  return null;
}

/**
 * The CPU card.
 * @param stats the newest values
 * @param data the answers
 * @returns its values
 */
function cpuOf(stats: Stats, data: BeszelData): BeszelCpu {
  const { system, detail } = data;
  const [user, kernel, ioWait] = stats.cpub;
  return {
    cores: detail.details?.cores || system.info.c || null,
    percent: percentOf(stats.cpu),
    tempC: cpuTemperature(stats.t),
    load1: stats.la[0] ?? null,
    load15: stats.la[2] ?? null,
    user: map(user, tenth),
    system: map(kernel, tenth),
    ioWait: map(ioWait, tenth),
    uptimeS: system.info.u,
    threads: stats.cpus.map((load) => whole(clampPercent(load))),
  };
}

/**
 * The RAM card.
 * @param stats the newest values
 * @returns its values
 */
function ramOf(stats: Stats): BeszelRam {
  const [total, used, cache, arc] = stats.mem;
  const swapTotalGb = memoryGb(stats.swap[0], stats.s);
  return {
    percent: percentOf(stats.mp),
    usedGb: memoryGb(used, stats.mu),
    totalGb: memoryGb(total, stats.m),
    cacheGb: memoryGb(cache, stats.mb),
    arcGb: memoryGb(arc, stats.mz) || null,
    // The agent leaves out what is zero: swap that is there but not used.
    swapUsedGb: swapTotalGb ? (memoryGb(stats.swap[1], stats.su) ?? 0) : null,
    swapTotalGb: swapTotalGb || null,
  };
}

/**
 * The GPUs, the one with the most memory first: it does not change with the load.
 * @param stats the newest values
 * @returns the GPUs
 */
export function gpusOf(stats: Stats): BeszelGpu[] {
  return Object.entries(stats.g)
    .toSorted(([a, one], [b, two]) => (two.mt ?? 0) - (one.mt ?? 0) || a.localeCompare(b))
    .map(([id, gpu]) => ({
      name: gpu.n === "" ? id : gpu.n,
      percent: percentOf(gpu.u),
      tempC: map(stats.t[gpu.n], whole),
      memUsedMb: map(gpu.mu, whole),
      memTotalMb: map(gpu.mt, whole),
      powerW: map(gpu.p, whole),
    }));
}

/**
 * A GPU in the values of another minute.
 * @param stats the values
 * @param name its name
 * @returns the GPU, undefined when it had no values then
 */
function gpuNamed(stats: Stats, name: string | undefined): BeszelGpu | undefined {
  return gpusOf(stats).find((gpu) => gpu.name === name);
}

/**
 * The speed of the network. A server without any traffic sends no value.
 * @param stats the values of a minute
 * @returns the speeds in bytes per second
 */
function speedOf(stats: Stats): { readonly downBps: number; readonly upBps: number } {
  const [sent, received] = stats.b;
  return {
    downBps: whole(received ?? (stats.nr ?? 0) * BYTES_PER_MB),
    upBps: whole(sent ?? (stats.ns ?? 0) * BYTES_PER_MB),
  };
}

/**
 * The network card.
 * @param stats the newest values
 * @param history the values of the last hour
 * @returns its values
 */
function networkOf(stats: Stats, history: readonly StatsRecord[]): BeszelNetwork {
  const interfaces = Object.entries(stats.ni).map(
    ([name, [upBps = 0, downBps = 0, sent = 0, received = 0]]) => ({
      name,
      downBps: whole(downBps),
      upBps: whole(upBps),
      moved: sent + received,
    }),
  );
  const now = speedOf(stats);
  const speeds = [now, ...history.map((record) => speedOf(record.stats))];
  return {
    ...now,
    peakBps: Math.max(...speeds.flatMap(({ downBps, upBps }) => [downBps, upBps])),
    trafficGb:
      interfaces.length === 0
        ? null
        : tenth(interfaces.reduce((sum, { moved }) => sum + moved, 0) / BYTES_PER_GB),
    interfaces: interfaces
      .toSorted((a, b) => b.moved - a.moved || a.name.localeCompare(b.name))
      .slice(0, MAX_ROWS)
      .map(({ name, downBps, upBps }): BeszelInterface => ({ name, downBps, upBps })),
  };
}

/**
 * The drive a file system is on.
 * @param fileSystem the name of the file system in Beszel, for example "nvme0n1p2" or "sda1"
 * @param smart the drives with SMART values
 * @returns the drive, for example "/dev/nvme0" or "/dev/sda", undefined when its name does not tell
 */
export function driveOf(fileSystem: string, smart: readonly SmartRecord[]): SmartRecord | undefined {
  return smart.find(({ name }) => {
    const device = name.replace(/^\/dev\//, "");
    if (!fileSystem.startsWith(device)) return false;
    const rest = fileSystem.slice(device.length);
    // "sda" is not the drive of "sdab1", and "nvme1" not that of "nvme10n1".
    return /\d$/.test(device) ? !/^\d/.test(rest) : /^\d*$/.test(rest);
  });
}

/**
 * The drives: what fails first, then the root file system, then the fullest.
 * @param stats the newest values
 * @param data the answers
 * @returns the rows
 */
function drivesOf(stats: Stats, data: BeszelData): BeszelDrive[] {
  const { system, detail } = data;
  const smart = detail.smart ?? [];
  const row = (
    name: string,
    { d, du }: { readonly d: number | null; readonly du: number | null },
    [readBps, writeBps]: readonly (number | null | undefined)[],
    health = "",
  ): BeszelDrive => {
    const drive = driveOf(name, smart);
    return {
      name,
      percent: d === null || du === null || d <= 0 ? null : whole(clampPercent((du / d) * 100)),
      usedGb: map(du, tenth),
      totalGb: map(d, tenth),
      tempC: drive?.temp ? whole(drive.temp) : null,
      readBps: map(readBps, whole),
      writeBps: map(writeBps, whole),
      failing: drive?.state === "FAILED" || !["", "ONLINE"].includes(health),
    };
  };
  const first = row(system.info.rdn === "" ? "Root" : system.info.rdn, stats, stats.dio);
  // The share the hub shows itself: it leaves out what the file system keeps for the administrator.
  const root = { ...first, percent: percentOf(stats.dp) ?? first.percent };
  const others = [
    ...Object.entries(stats.efs).map(([name, fs]) => row(name, fs, [fs.rb, fs.wb])),
    ...Object.entries(stats.z)
      .filter(([, pool]) => !pool.hu)
      .map(([name, pool]) => row(pool.n === "" ? name : pool.n, pool, [pool.rb, pool.wb], pool.h)),
  ].toSorted((a, b) => (b.percent ?? 0) - (a.percent ?? 0) || a.name.localeCompare(b.name));
  return [root, ...others].toSorted((a, b) => Number(b.failing) - Number(a.failing)).slice(0, MAX_ROWS);
}

/** Exit codes of a container that was stopped and did not fail: 0, and 143 after `docker stop`. */
const STOPPED_CODES = new Set(["0", "143"]);

/**
 * How a container is doing, by the rules of Beszel's own page.
 * @param record the container
 * @returns its state
 */
export function containerState(record: ContainerRecord): BeszelContainer["state"] {
  const { status, health } = record;
  if (/^(?:Restarting|Dead)/.test(status)) return "crashed";
  const code = /^Exited \((\d+)\)/.exec(status)?.[1];
  if (code !== undefined) return STOPPED_CODES.has(code) ? "stopped" : "crashed";
  if (status.endsWith("(Paused)")) return "paused";
  // A hub without the status only knows containers that run.
  if (status !== "" && !status.startsWith("Up")) return "stopped";
  if (health === 3) return "unhealthy";
  return health === 1 ? "starting" : "running";
}

/** A container the agent has left out of more than one report in a row is missing. */
const MISSING_AFTER_MS = 1.5 * BESZEL_VALUES_INTERVAL_MS;

/** The order of the containers: what needs attention first, what is off last. */
const CONTAINER_ORDER: readonly BeszelContainer["state"][] = [
  "crashed",
  "missing",
  "unhealthy",
  "starting",
  "running",
  "paused",
  "stopped",
];

/**
 * The containers: problems first, then the busiest. An agent only reports the containers that run (unless it is told
 * otherwise), and the hub keeps the last report of the others for up to 70 minutes. They must not look as if they ran (D129).
 * @param records the containers of the server
 * @param system the server
 * @returns the rows
 */
function containersOf(records: readonly ContainerRecord[], system: SystemRecord): BeszelContainer[] {
  // Measured with the clock of the hub. A server that is down reports nothing, and the badge says so.
  const reported = system.status === "up" ? Date.parse(system.updated) || 0 : 0;
  const newest = Math.max(reported, ...records.map(({ updated }) => updated ?? 0));
  const silentMs = ({ updated }: ContainerRecord): number => (updated === null ? 0 : newest - updated);
  const isMissing = (record: ContainerRecord): boolean => silentMs(record) > MISSING_AFTER_MS;
  const present = new Set(records.filter((record) => !isMissing(record)).map(({ name }) => name));
  return (
    records
      // A container that was made again has a new record; the old one says nothing any more.
      .filter((record) => !isMissing(record) || !present.has(record.name))
      .map((record): BeszelContainer => {
        const { name } = record;
        if (isMissing(record)) {
          const minutes = whole(silentMs(record) / 60_000);
          return { name, state: "missing", status: `Last seen ${minutes} min ago`, cpu: 0, memMb: 0 };
        }
        return {
          name,
          state: containerState(record),
          status: record.status,
          cpu: tenth(record.cpu ?? 0),
          memMb: whole(record.memory ?? 0),
        };
      })
      .toSorted(
        (a, b) =>
          CONTAINER_ORDER.indexOf(a.state) - CONTAINER_ORDER.indexOf(b.state) ||
          b.cpu - a.cpu ||
          b.memMb - a.memMb ||
          a.name.localeCompare(b.name),
      )
  );
}

/**
 * The temperatures, the hottest first.
 * @param stats the newest values
 * @param history the values of the last hour
 * @returns the rows
 */
function temperaturesOf(stats: Stats, history: readonly StatsRecord[]): BeszelTemperature[] {
  return Object.entries(stats.t)
    .flatMap(([name, now]) => {
      if (now === null) return [];
      const hour = [now, ...history.map((record) => record.stats.t[name] ?? now)];
      return [{ name, tempC: whole(now), minC: whole(Math.min(...hour)), maxC: whole(Math.max(...hour)) }];
    })
    .toSorted((a, b) => b.tempC - a.tempC || a.name.localeCompare(b.name))
    .slice(0, MAX_ROWS);
}

/**
 * Every server of the hub: those that do not answer first, then by name.
 * @param records the servers
 * @returns the rows
 */
function systemsOf(records: readonly SystemRecord[]): BeszelSystemRow[] {
  return records
    .map(({ name, status, info }) => ({
      name,
      state: status,
      uptimeS: info.u,
      cpu: percentOf(info.cpu),
      ram: percentOf(info.mp),
      disk: percentOf(info.dp),
    }))
    .toSorted(
      (a, b) => Number(b.state === "down") - Number(a.state === "down") || a.name.localeCompare(b.name),
    );
}

/**
 * A line of a graph: one point per minute, at its place in the hour, so that a time without values stays a gap.
 * @param history the values of the last hour, newest first
 * @param value reads the value of a minute
 * @returns the points, oldest first, null where unknown
 */
function line(
  history: readonly StatsRecord[],
  value: (stats: Stats) => number | null | undefined,
): (number | null)[] {
  const points = Array.from({ length: BESZEL_HISTORY_POINTS }, (): number | null => null);
  const newest = Math.max(...history.map(({ created }) => created));
  for (const { created, stats } of history) {
    const age = Math.round((newest - created) / BESZEL_VALUES_INTERVAL_MS);
    const place = BESZEL_HISTORY_POINTS - 1 - age;
    if (place in points) points[place] = map(value(stats), tenth);
  }
  return points;
}

/** What counts as a problem of a container. */
const ISSUE_STATES = new Set<BeszelContainer["state"]>(["crashed", "unhealthy", "missing"]);

/**
 * The values of the round view, whatever cards are chosen.
 * @param data the answers of the hub
 * @returns the values
 */
function ringsOf(data: BeszelData): BeszelRings {
  const { system, detail } = data;
  const { stats } = detail;
  const cpu = stats === null ? null : cpuOf(stats, data);
  const ram = stats === null ? null : ramOf(stats);
  const [first, ...others] = stats === null ? [] : drivesOf(stats, data);
  // drivesOf puts failing drives first; without one the fullest counts.
  const drive =
    first === undefined || first.failing
      ? first
      : others.reduce((full, each) => ((each.percent ?? -1) > (full.percent ?? -1) ? each : full), first);
  const containers = detail.containers ? containersOf(detail.containers, system) : [];
  return {
    cpu: cpu && { percent: cpu.percent, tempC: cpu.tempC },
    ram: ram && { percent: ram.percent, usedGb: ram.usedGb },
    drive: drive
      ? { name: drive.name, percent: drive.percent, tempC: drive.tempC, failing: drive.failing }
      : null,
    issues: containers.filter(({ state }) => ISSUE_STATES.has(state)).length,
  };
}

/**
 * Build the numbers of the card.
 * @param data the answers of the hub
 * @param stale whether they are outdated
 * @param layout the cards on the screen
 * @param withHistory whether the cards draw their graphs
 * @returns the card
 */
export function buildBeszelStatus(
  data: BeszelData,
  stale: boolean,
  layout: readonly BeszelCardId[],
  withHistory: boolean,
): BeszelStatusCard {
  const { system, systems, detail } = data;
  const { stats } = detail;
  const history = detail.history ?? [];
  const shows = (id: BeszelCardId): boolean => layout.includes(id);
  /**
   * A part of the card.
   * @param id the card it belongs to
   * @param build builds it from the newest values
   * @returns the part, null when the card is not on the screen or the hub has no values
   */
  const part = <T>(id: BeszelCardId, build: (values: Stats) => T): T | null =>
    shows(id) && stats !== null ? build(stats) : null;
  /**
   * The lines of a graph.
   * @param id the card it belongs to
   * @param build builds them
   * @returns the lines, null when the card draws none
   */
  const graph = <T>(id: BeszelCardId, build: () => T): T | null =>
    withHistory && shows(id) && history.length > 0 ? build() : null;
  const gpus = part("gpu", gpusOf) ?? [];
  const main = gpus[0]?.name;
  return {
    kind: "status",
    name: system.name,
    stale,
    state: system.status,
    cpu: part("cpu", (values) => cpuOf(values, data)),
    ram: part("ram", ramOf),
    gpus: gpus.slice(0, MAX_ROWS),
    network: part("network", (values) => networkOf(values, history)),
    drives: part("drives", (values) => drivesOf(values, data)),
    containers: shows("containers") && detail.containers ? containersOf(detail.containers, system) : null,
    temperatures: part("temperatures", (values) => temperaturesOf(values, history)),
    systems: shows("systems") ? systemsOf(systems) : null,
    rings: ringsOf(data),
    history: {
      cpu: graph("cpu", () => ({
        load: line(history, ({ cpu }) => cpu),
        temp: line(history, ({ t }) => cpuTemperature(t)),
      })),
      ram: graph("ram", () => ({ load: line(history, ({ mp }) => mp), temp: line(history, () => null) })),
      gpu: graph("gpu", () => ({
        load: line(history, (each) => gpuNamed(each, main)?.percent),
        temp: line(history, (each) => gpuNamed(each, main)?.tempC),
      })),
      network: graph("network", () => ({
        down: line(history, (each) => speedOf(each).downBps),
        up: line(history, (each) => speedOf(each).upBps),
      })),
    },
  };
}
