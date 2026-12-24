/**
 * Unraid content source: the card view model shown by the Unraid template and
 * the input rules for the server URL and the API key.
 *
 * Everything here is free of Electron/DOM/network access so it is unit-tested
 * in Node and shared by the main process (builds the card) and the template
 * page (renders it, type-only).
 *
 * The data comes from the official Unraid GraphQL API (`POST <origin>/graphql`,
 * header `x-api-key`, a key with the VIEWER role is enough).
 */

import * as z from "zod";
import { MessageCardSchema } from "../../sourcekit/messageCard";

/** Printable ASCII without spaces; the real keys are long hex-like strings. */
export const UNRAID_KEY_PATTERN = /^[\x21-\x7E]{8,256}$/;

/** Result of the main-process key store query (no secrets). */
export const UnraidStatusSchema = z.object({
  hasKey: z.boolean(),
  encryptionAvailable: z.boolean(),
});
export type UnraidStatus = z.infer<typeof UnraidStatusSchema>;

const Percent = z.number().int().min(0).max(100);
const Count = z.number().int().min(0);
const Bytes = z.number().min(0);

/** A resource that has a capacity (RAM, array, cache pool). Sizes are in bytes. */
const CapacitySchema = z.object({
  percent: Percent,
  usedBytes: Bytes,
  totalBytes: Bytes,
});
export type CapacityCard = z.infer<typeof CapacitySchema>;

/** A running/total pair (Docker containers, virtual machines). */
const RunningSchema = z.object({ running: Count, total: Count });
export type RunningCard = z.infer<typeof RunningSchema>;

/**
 * Overall health shown as the header badge.
 * - `ok`: array started, no problem known
 * - `checking`: a parity check/sync is running (see `parityProgress`)
 * - `attention`: array started but a disk or the parity needs attention
 * - `stopped`: array not started
 */
export const UnraidHealthSchema = z.enum(["ok", "checking", "attention", "stopped"]);
export type UnraidHealth = z.infer<typeof UnraidHealthSchema>;

/** A cache pool of the card. */
const PoolSchema = CapacitySchema.extend({ label: z.string().max(32) });

/** The most disk temperatures on the card (the template shows as many as fit). */
export const MAX_DISK_TEMPS = 32;
/** The most cache pools on the card besides the first one. */
export const MAX_MORE_POOLS = 4;

/**
 * The status card the template renders. Every section is nullable: the API
 * answers partially (e.g. no VM service, no cache pool, sensors not readable) and
 * the template then shows a placeholder instead of a wrong number.
 *
 * Values are rounded (whole percent, whole °C) on purpose: the display is slow
 * (see docs/architecture.md), so the card must only change when something
 * visible changes. The uptime is therefore sent as the boot time and counted by
 * the template, not as an ever-changing duration.
 */
export const StatusCardSchema = z.object({
  kind: z.literal("status"),
  /** True when the latest refresh failed and the numbers may be outdated. */
  stale: z.boolean(),
  hostname: z.string().max(64),
  /** Unraid OS version, e.g. "7.2.0". */
  version: z.string().max(32).nullable(),
  health: UnraidHealthSchema,
  /** Parity check progress 0–100 while `health` is "checking", else null. */
  parityProgress: Percent.nullable(),
  cpu: z
    .object({
      percent: Percent,
      /** Logical CPUs, null when unknown. */
      threads: Count.nullable(),
      /** Package temperature in °C, null when no sensor is readable. */
      tempC: z.number().int().nullable(),
    })
    .nullable(),
  ram: CapacitySchema.nullable(),
  array: CapacitySchema.extend({
    /** Data disks (parity excluded). */
    disks: Count,
    /** Average temperature of the spinning disks in °C, null when unknown. */
    avgTempC: z.number().int().nullable(),
    /** The temperature of every data disk in the order of the API, null when spun down or unreadable. */
    temps: z.array(z.number().int().nullable()).max(MAX_DISK_TEMPS),
  }).nullable(),
  /** The first cache pool, null when the server has none. */
  cache: PoolSchema.nullable(),
  /** The further cache pools, shown where the display has the room. */
  morePools: z.array(PoolSchema).max(MAX_MORE_POOLS),
  docker: RunningSchema.nullable(),
  vms: RunningSchema.nullable(),
  /** When the server booted (epoch ms), null when unknown. */
  bootTimeMs: z.number().nullable(),
});
export type StatusCard = z.infer<typeof StatusCardSchema>;

/** Everything the template can be asked to show. */
export const UnraidCardSchema = z.discriminatedUnion("kind", [StatusCardSchema, MessageCardSchema]);
export type UnraidCard = z.infer<typeof UnraidCardSchema>;

// ---------------------------------------------------------------------------
// GraphQL response (`data` object) and its mapping to the card
// ---------------------------------------------------------------------------

/**
 * A finite number from a number or a numeric string (GraphQL BigInt values may
 * arrive as strings). NaN, Infinity, empty strings and any other type give null.
 * @param value the raw value
 * @returns the number, or null
 */
function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

// The leaf fields are `optional()` so a missing key (key-optional in Zod) gives null instead of failing the section.
const LooseNumber = z.unknown().optional().transform(toFiniteNumber);
const LooseString = z
  .unknown()
  .optional()
  .transform((value) => (typeof value === "string" ? value : null));
const LooseBoolean = z
  .unknown()
  .optional()
  .transform((value) => (typeof value === "boolean" ? value : null));
/** The boot timestamp (ISO-8601 text) or, tolerated, an uptime in seconds (a number). */
const LooseUptime = z
  .unknown()
  .optional()
  .transform((value): string | number | null => {
    if (typeof value === "string") return value;
    return toFiniteNumber(value);
  });

/**
 * An optional object section: a missing, null or malformed section becomes null
 * and never invalidates its siblings.
 * @param shape the (already lenient) fields of the section
 * @returns the schema of the section
 */
function section<T extends z.ZodRawShape>(shape: T) {
  return z
    .object(shape)
    .nullish()
    .transform((value) => value ?? null)
    .catch(null);
}

/** Hostname, boot time, logical CPUs and Unraid version, flattened. */
const InfoSchema = section({
  os: section({ hostname: LooseString, uptime: LooseUptime }),
  cpu: section({ threads: LooseNumber }),
  versions: section({ core: section({ unraid: LooseString }) }),
}).transform((info) =>
  info === null
    ? null
    : {
        hostname: info.os?.hostname ?? null,
        uptime: info.os?.uptime ?? null,
        threads: info.cpu?.threads ?? null,
        version: info.versions?.core?.unraid ?? null,
      },
);

/** CPU load and memory (bytes). */
const MetricsSchema = section({
  cpu: section({ percentTotal: LooseNumber }),
  memory: section({ total: LooseNumber, used: LooseNumber, percentTotal: LooseNumber }),
}).transform((metrics) =>
  metrics === null ? null : { cpuPercent: metrics.cpu?.percentTotal ?? null, memory: metrics.memory },
);

/** One data disk: its temperature, null when spun down or unreadable. */
const DiskSchema = z
  .object({ temp: LooseNumber })
  .transform((disk) => disk.temp)
  .catch(null);

/** One cache device: name and filesystem usage in KiB (`fsUsed` is derived from size and free when absent). */
const CacheDiskSchema = z
  .object({ name: LooseString, fsSize: LooseNumber, fsFree: LooseNumber, fsUsed: LooseNumber })
  .transform((disk): { name: string | null; size: number | null; used: number | null } | null => ({
    name: disk.name,
    size: disk.fsSize,
    used: disk.fsUsed ?? (disk.fsSize !== null && disk.fsFree !== null ? disk.fsSize - disk.fsFree : null),
  }))
  .catch(null);

/** The array: state, capacity (KiB), parity check, the disks' temperatures and the cache devices. */
const ArraySectionSchema = section({
  state: LooseString,
  capacity: section({ kilobytes: section({ free: LooseNumber, used: LooseNumber, total: LooseNumber }) }),
  parityCheckStatus: section({ status: LooseString, progress: LooseNumber, running: LooseBoolean }),
  disks: z
    .array(DiskSchema)
    .nullish()
    .transform((disks) => disks ?? null)
    .catch(null),
  caches: z
    .array(CacheDiskSchema)
    .nullish()
    .transform((caches) => caches ?? null)
    .catch(null),
}).transform((array) =>
  array === null
    ? null
    : {
        state: array.state,
        capacity: array.capacity?.kilobytes ?? null,
        parity: array.parityCheckStatus,
        diskTemps: array.disks,
        caches: array.caches,
      },
);

/** One hardware sensor: its type, reading and unit (garbage entries become null). */
const SensorSchema = z
  .object({
    type: LooseString,
    current: section({ value: LooseNumber, unit: LooseString }),
  })
  .transform((sensor): { type: string | null; value: number | null; unit: string | null } | null => ({
    type: sensor.type,
    value: sensor.current?.value ?? null,
    unit: sensor.current?.unit ?? null,
  }))
  .catch(null);

/**
 * The sensor list, queried as its own root-level alias (`cpuSensors`) so a failure of the temperature
 * feature cannot null the main `metrics` section. `metrics.temperature.summary` is unusable: it mixes
 * fan speeds and voltages into "CELSIUS".
 */
const CpuSensorsSchema = section({
  temperature: section({
    sensors: z
      .array(SensorSchema)
      .nullish()
      .transform((sensors) => sensors ?? null)
      .catch(null),
  }),
}).transform((metrics) => metrics?.temperature?.sensors ?? null);

/** The states of a container/VM list (an entry without a usable state counts as "not running"). */
const StateListSchema = z.array(
  z
    .object({ state: LooseString })
    .transform((item) => item.state ?? "")
    .catch(""),
);

const DockerSchema = section({ containers: StateListSchema }).transform((docker) =>
  docker === null ? null : docker.containers,
);
const VmsSchema = section({ domains: StateListSchema }).transform((vms) =>
  vms === null ? null : vms.domains,
);

/**
 * The `data` object of the dashboard query. Lenient on purpose: GraphQL answers
 * partially (a section can fail on its own, e.g. no VM service), so every section is
 * normalized to `value | null` and a broken or missing section never invalidates the
 * others. Rejected only when `data` is not an object or no section is usable at all (the CPU
 * sensors alone do not count: they only add a temperature to a dashboard).
 */
export const UnraidResponseSchema = z
  .object({
    info: InfoSchema,
    metrics: MetricsSchema,
    array: ArraySectionSchema,
    docker: DockerSchema,
    vms: VmsSchema,
    cpuSensors: CpuSensorsSchema,
  })
  .transform((value, ctx) => {
    // The sensors alone do not make a dashboard: they are a bonus on top of the other sections.
    const dashboard = [value.info, value.metrics, value.array, value.docker, value.vms];
    if (dashboard.every((part) => part === null)) {
      ctx.issues.push({ code: "custom", message: "no usable section", input: value });
      return z.NEVER;
    }
    return value;
  });
export type UnraidResponse = z.infer<typeof UnraidResponseSchema>;

const MAX_SAFE = Number.MAX_SAFE_INTEGER;

/**
 * Round and clamp to an integer range.
 * @param value a finite number
 * @param min the lower bound
 * @param max the upper bound
 * @returns the rounded value inside the bounds
 */
function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

/**
 * Text for the card: trimmed and cut to the card limit.
 * @param value the raw text (null when absent)
 * @param max the card's length limit
 * @returns the text, or null when it is absent or blank
 */
function cardText(value: string | null, max: number): string | null {
  const text = value?.trim().slice(0, max).trimEnd() ?? "";
  return text === "" ? null : text;
}

/**
 * A capacity section of the card.
 * @param used the used amount (null when unknown)
 * @param total the total amount (null when unknown)
 * @param factor multiplier to bytes
 * @param percent a percentage reported by the server, used instead of used/total when given
 * @returns the capacity, or null when used/total are unknown or total is not positive
 */
function toCapacity(
  used: number | null,
  total: number | null,
  factor: number,
  percent: number | null = null,
): CapacityCard | null {
  if (used === null || total === null || total <= 0) return null;
  return {
    percent: clampInt(percent ?? (used / total) * 100, 0, 100),
    usedBytes: clampInt(used * factor, 0, MAX_SAFE),
    totalBytes: clampInt(total * factor, 0, MAX_SAFE),
  };
}

/**
 * Count the running entries of a Docker/VM list.
 * @param states the state strings (null: the list is unavailable)
 * @returns running/total, or null when the list is unavailable
 */
function toRunning(states: readonly string[] | null): RunningCard | null {
  if (states === null) return null;
  return {
    running: states.filter((state) => state.toUpperCase() === "RUNNING").length,
    total: states.length,
  };
}

/**
 * The boot time (epoch ms) from the `uptime` field.
 * @param uptime an ISO-8601 boot timestamp, or an uptime in seconds
 * @param now the current time (epoch ms)
 * @returns the boot time, or null when it cannot be determined
 */
function toBootTime(uptime: string | number | null, now: number): number | null {
  if (uptime === null) return null;
  if (typeof uptime === "string") {
    const parsed = Date.parse(uptime);
    return Number.isFinite(parsed) ? parsed : null;
  }
  const boot = now - uptime * 1000;
  // Whole minutes: "now minus uptime" jitters by a second per poll and must not change the card each time.
  return uptime >= 0 && Number.isFinite(boot) ? Math.round(boot / 60_000) * 60_000 : null;
}

/**
 * Overall health of the server.
 * @param state the array state (STARTED, STOPPED, ...), null when unknown
 * @param parity the parity check section
 * @returns the health and, while a check runs, its progress
 */
function toHealth(
  state: string | null,
  parity: { status: string | null; progress: number | null; running: boolean | null } | null,
): { health: UnraidHealth; parityProgress: number | null } {
  const upper = state?.toUpperCase() ?? "";
  if (upper === "STOPPED") return { health: "stopped", parityProgress: null };
  if (parity?.running === true) {
    return {
      health: "checking",
      parityProgress: parity.progress === null ? null : clampInt(parity.progress, 0, 100),
    };
  }
  const failed = parity?.status?.toUpperCase().includes("FAIL") === true;
  return { health: upper === "STARTED" && !failed ? "ok" : "attention", parityProgress: null };
}

/**
 * The array section of the card.
 * @param array the array part of the response (null when it is unavailable)
 * @returns the section, or null when the capacity is unknown
 */
function toArrayCard(array: UnraidResponse["array"]): StatusCard["array"] {
  const capacity = array?.capacity ?? null;
  if (array === null || capacity === null) return null;
  const base = toCapacity(capacity.used, capacity.total, 1024);
  if (base === null) return null;
  const diskTemps = array.diskTemps ?? [];
  // Spun-down disks report no temperature: average the readable ones only.
  const temps = diskTemps.filter((temp): temp is number => temp !== null);
  const average = temps.reduce((sum, temp) => sum + temp, 0) / temps.length;
  return {
    ...base,
    disks: diskTemps.length,
    avgTempC: temps.length === 0 ? null : clampInt(average, -273, 1000),
    temps: diskTemps
      .slice(0, MAX_DISK_TEMPS)
      .map((temp) => (temp === null ? null : clampInt(temp, -273, 1000))),
  };
}

/**
 * The cache pools of the card: every cache device with a usable size. The further devices of a pool
 * report none, so each pool appears once.
 * @param array the array part of the response (null when it is unavailable)
 * @returns the pools in the order of the API, none when the server has no (usable) cache pool
 */
function toPools(array: UnraidResponse["array"]): NonNullable<StatusCard["cache"]>[] {
  return (array?.caches ?? []).flatMap((disk) => {
    const capacity = disk === null ? null : toCapacity(disk.used, disk.size, 1024);
    return disk === null || capacity === null
      ? []
      : [{ ...capacity, label: cardText(disk.name, 32) ?? "Cache" }];
  });
}

/** Plausible CPU temperature range in °C; readings outside it are sensor garbage. */
const CPU_TEMP_MIN_C = 0;
const CPU_TEMP_MAX_C = 120;

/**
 * The CPU temperature: the hottest CPU sensor. Only sensors whose type starts with "CPU" and whose
 * unit is CELSIUS count, with a reading inside the plausible range (other types such as fans or
 * voltages are mislabelled "CELSIUS" by some boards).
 * @param sensors the sensor list (null when it is unavailable)
 * @returns whole degrees Celsius, or null when no CPU sensor is readable
 */
function toCpuTemp(sensors: UnraidResponse["cpuSensors"]): number | null {
  const readings: number[] = [];
  for (const sensor of sensors ?? []) {
    if (sensor === null || sensor.value === null) continue;
    const isCpu = sensor.type?.toUpperCase().startsWith("CPU") === true;
    const inRange = sensor.value >= CPU_TEMP_MIN_C && sensor.value <= CPU_TEMP_MAX_C;
    if (isCpu && sensor.unit?.toUpperCase() === "CELSIUS" && inRange) readings.push(sensor.value);
  }
  return readings.length === 0 ? null : Math.round(Math.max(...readings));
}

/**
 * Build the status card.
 * @param data the validated `data` object of the dashboard query
 * @param stale whether the numbers are known to be outdated
 * @param now the current time (epoch ms), used when the server reports an uptime duration
 * @returns the card for the template
 */
export function buildStatusCard(data: UnraidResponse, stale: boolean, now: number): StatusCard {
  const { health, parityProgress } = toHealth(data.array?.state ?? null, data.array?.parity ?? null);
  const memory = data.metrics?.memory ?? null;
  const cpuPercent = data.metrics?.cpuPercent ?? null;
  const threads = data.info?.threads ?? null;
  const [cache = null, ...morePools] = toPools(data.array);

  return {
    kind: "status",
    stale,
    hostname: cardText(data.info?.hostname ?? null, 64) ?? "Unraid",
    version: cardText(data.info?.version ?? null, 32),
    health,
    parityProgress,
    cpu:
      cpuPercent === null
        ? null
        : {
            percent: clampInt(cpuPercent, 0, 100),
            threads: threads === null ? null : clampInt(threads, 0, MAX_SAFE),
            tempC: toCpuTemp(data.cpuSensors),
          },
    ram: memory === null ? null : toCapacity(memory.used, memory.total, 1, memory.percentTotal),
    array: toArrayCard(data.array),
    cache,
    morePools: morePools.slice(0, MAX_MORE_POOLS),
    docker: toRunning(data.docker),
    vms: toRunning(data.vms),
    bootTimeMs: toBootTime(data.info?.uptime ?? null, now),
  };
}
