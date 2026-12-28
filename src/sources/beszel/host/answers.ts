/**
 * The records of the hub (PocketBase collections `systems`, `system_stats`, `system_details`, `containers` and
 * `smart_devices`), reduced to what the cards need.
 *
 * Beszel may change the values in a minor version, so every one is optional: what is missing or has another type is null,
 * and only an answer that is no list of records at all is refused. Its field names are the short ones of the agent
 * (`internal/entities/system/system.go`); it leaves out most values that are zero.
 */

import * as z from "zod";
import { BESZEL_ID_PATTERN, BeszelSystemStateSchema } from "../model";

const num = z.number().nullable().catch(null);
const text = z.string().catch("");
const nums = z.array(z.number()).catch([]);

/**
 * A map of the agent (sensors, file systems, GPUs, ...), by the name of the entry.
 * @param entry the schema of an entry
 * @returns the schema; anything else is an empty map
 */
function mapOf<T extends z.ZodType>(entry: T) {
  return z.record(z.string(), entry).catch({});
}

/**
 * A page of records; one that does not match is left out.
 * @param record the schema of a record
 * @returns the schema of the page, which gives the records
 */
export function recordsOf<T>(record: z.ZodType<T>): z.ZodType<T[]> {
  return z.object({ items: z.array(z.unknown()) }).transform(({ items }) =>
    items.flatMap((item) => {
      const parsed = record.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    }),
  );
}

/** A server of the hub with its newest summary. */
export const SystemRecordSchema = z.object({
  id: z.string().regex(BESZEL_ID_PATTERN),
  name: text,
  status: BeszelSystemStateSchema.catch("pending"),
  /** Changes with every new value. */
  updated: text,
  info: z
    .object({
      /** The uptime in seconds. */
      u: num,
      /** The percentages of the CPU, the memory and the root file system. */
      cpu: num,
      mp: num,
      dp: num,
      /** The name of the root file system. */
      rdn: text,
      /** The cores of the CPU, from a hub without `system_details`. */
      c: num,
    })
    .catch({ u: null, cpu: null, mp: null, dp: null, rdn: "", c: null }),
});
export type SystemRecord = z.infer<typeof SystemRecordSchema>;

/** Sizes in GB (1024³ bytes), rates in bytes per second. */
const FileSystemSchema = z.object({ d: num, du: num, rb: num, wb: num });
const PoolSchema = z.object({
  /** The name to show, when it is not that of the entry. */
  n: text,
  d: num,
  du: num,
  rb: num,
  wb: num,
  /** ONLINE, DEGRADED, FAULTED, ... */
  h: text,
  /** The same pool is in the list of the file systems. */
  hu: z.boolean().catch(false),
});
const GpuRecordSchema = z.object({
  n: text,
  /** Load in percent, memory in MB, power in W. */
  u: num,
  mu: num,
  mt: num,
  p: num,
});

/** The values of one minute. */
export const StatsSchema = z.object({
  cpu: num,
  /** user, system, iowait, steal, idle, ... in percent. */
  cpub: nums,
  /** The load of every thread. */
  cpus: nums,
  /** The load average of 1, 5 and 15 minutes. */
  la: nums,
  /** Memory: percent, then [total, used, buffers and cache, ZFS cache] in bytes, or in GB from an older agent. */
  mp: num,
  mem: nums,
  m: num,
  mu: num,
  mb: num,
  mz: num,
  /** Swap: [total, used] in bytes, or in GB from an older agent. */
  swap: nums,
  s: num,
  su: num,
  /** The root file system: GB and percent, then [read, write]. */
  d: num,
  du: num,
  dp: num,
  dio: nums,
  efs: mapOf(FileSystemSchema),
  z: mapOf(PoolSchema),
  /** The network: [sent, received] bytes per second, or in MB from an older agent. */
  b: nums,
  ns: num,
  nr: num,
  /** Every interface: [up, down, total up, total down]. */
  ni: mapOf(nums),
  /** The temperature of every sensor, also of the GPUs (under their names). */
  t: mapOf(num),
  g: mapOf(GpuRecordSchema),
});
export type Stats = z.infer<typeof StatsSchema>;

/** The values of one minute with the time they were stored. */
export const StatsRecordSchema = z.object({
  /** For example "2026-06-17 09:41:00.123Z". */
  created: z
    .string()
    .transform((at) => Date.parse(at.replace(" ", "T")))
    .refine((at) => Number.isFinite(at)),
  stats: StatsSchema,
});
export type StatsRecord = z.infer<typeof StatsRecordSchema>;

/** The hardware of a server. */
export const DetailsRecordSchema = z.object({ cores: num });
export type DetailsRecord = z.infer<typeof DetailsRecordSchema>;

/** A container of a server. */
export const ContainerRecordSchema = z.object({
  name: z.string().min(1),
  /** What Docker says ("Up 3 days", "Exited (1) 2 hours ago"). */
  status: text,
  /** 0 none, 1 starting, 2 healthy, 3 unhealthy. */
  health: num,
  cpu: num,
  /** In MB. */
  memory: num,
  /** When the agent last reported it, in milliseconds. Once an hour the hub deletes those older than ten minutes. */
  updated: num,
});
export type ContainerRecord = z.infer<typeof ContainerRecordSchema>;

/** A drive with SMART values. */
export const SmartRecordSchema = z.object({
  /** For example "/dev/nvme0". */
  name: z.string().min(1),
  /** PASSED, FAILED, ... */
  state: text,
  temp: num,
});
export type SmartRecord = z.infer<typeof SmartRecordSchema>;

/** What the hub knows about one server; null for a part that was not asked for or could not be read. */
export interface SystemDetail {
  /** The newest values, null when the hub has none (yet). */
  readonly stats: Stats | null;
  /** The values of the last hour, newest first. */
  readonly history: readonly StatsRecord[] | null;
  readonly details: DetailsRecord | null;
  readonly containers: readonly ContainerRecord[] | null;
  readonly smart: readonly SmartRecord[] | null;
}
