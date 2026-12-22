/**
 * CPU load from `/proc/stat`. The file counts, per logical CPU ("thread") and for
 * all of them together, the time spent in each state since boot. A load needs two samples: the share of the time
 * between them that was not idle. The reader keeps the previous sample, so its first answer has no load.
 *
 * `/proc/stat` shows the host's CPUs in the container in every network mode. The reading of the file is
 * injected; this module only parses text.
 *
 * Columns (proc(5)): user nice system idle iowait irq softirq steal guest guest_nice. guest and guest_nice are
 * already counted in user and nice, so the total is the sum of the first eight; idle time is idle plus iowait (as in
 * `top`). Kernels before 2.6.11 have fewer columns; four are the least that make sense.
 */

/** The time of one CPU line since boot, in clock ticks. */
export interface CpuTimes {
  /** The sum of all states. */
  readonly total: number;
  /** idle plus iowait. */
  readonly idle: number;
}

/** One reading of `/proc/stat`. */
export interface ProcStatSample {
  /** The line of all CPUs together (`cpu`), null when missing or unreadable. */
  readonly all: CpuTimes | null;
  /** The lines of the logical CPUs (`cpu0`, `cpu1`, ...) by their kernel index. */
  readonly threads: ReadonlyMap<number, CpuTimes>;
}

/** The load of one logical CPU. */
export interface ThreadLoad {
  /** The kernel index (`cpu3` → 3). Offline CPUs have no line, so the indexes may have gaps. */
  readonly index: number;
  /** The load in percent, 0 to 100. */
  readonly percent: number;
}

/** The CPU load between two samples. */
export interface CpuLoad {
  /** The load of all CPUs together in percent, null when it cannot be computed. */
  readonly totalPercent: number | null;
  /** The loads of the logical CPUs that are in both samples, ascending by index. */
  readonly threads: readonly ThreadLoad[];
}

/** A CPU line: `cpu` or `cpu<index>`, then the counters. */
const CPU_LINE = /^cpu(\d*)\s+(.*)$/;
const COUNTER = /^\d+$/;
/** proc(5): user, nice, system and idle exist in every kernel the image can run on. */
const MIN_COLUMNS = 4;
/** guest and guest_nice (columns 9 and 10) are already in user and nice. */
const SUMMED_COLUMNS = 8;
const IDLE_COLUMN = 3;
const IOWAIT_COLUMN = 4;
/** The largest CPU count a Linux kernel can be built for (NR_CPUS); higher indexes are not from the kernel. */
const MAX_THREADS = 8192;

/**
 * Parse the counters of one CPU line.
 * @param fields the text after the name
 * @returns the times, or null when there are too few columns or a column is no counter
 */
function parseTimes(fields: string): CpuTimes | null {
  const columns = fields.trim().split(/\s+/).slice(0, SUMMED_COLUMNS);
  if (columns.length < MIN_COLUMNS || !columns.every((column) => COUNTER.test(column))) return null;
  const values = columns.map(Number);
  if (!values.every((value) => Number.isSafeInteger(value))) return null;
  const total = values.reduce((sum, value) => sum + value, 0);
  const idle = values.slice(IDLE_COLUMN, IOWAIT_COLUMN + 1).reduce((sum, value) => sum + value, 0);
  return { total, idle };
}

/**
 * Parse `/proc/stat`. Lines that are not CPU lines (intr, ctxt, btime, ...) are skipped; of a line that appears
 * twice the first counts.
 * @param text the file's content
 * @returns the sample; `all` null and no threads when the text has no CPU line
 */
export function parseProcStat(text: string): ProcStatSample {
  let all: CpuTimes | null = null;
  let seenAll = false;
  const threads = new Map<number, CpuTimes>();
  for (const line of text.split(/\r?\n/)) {
    const match = CPU_LINE.exec(line);
    if (!match) continue;
    const [, digits = "", fields = ""] = match;
    const times = parseTimes(fields);
    if (digits === "") {
      if (!seenAll) all = times;
      seenAll = true;
      continue;
    }
    const index = Number(digits);
    if (times === null || index >= MAX_THREADS || threads.has(index)) continue;
    threads.set(index, times);
  }
  return { all, threads };
}

/**
 * The load between two readings of one CPU line.
 * @param before the earlier reading
 * @param after the later reading
 * @returns the load in percent (clamped to 0–100, as iowait can run backwards), or null when no time passed or the
 *   counters went back (a reset)
 */
export function loadBetween(before: CpuTimes, after: CpuTimes): number | null {
  const total = after.total - before.total;
  if (total <= 0) return null;
  const busy = total - (after.idle - before.idle);
  return Math.min(100, Math.max(0, (100 * busy) / total));
}

/**
 * The CPU load between two samples.
 * @param before the earlier sample
 * @param after the later sample
 * @returns the total load and the loads of the threads in both samples
 */
export function cpuLoad(before: ProcStatSample, after: ProcStatSample): CpuLoad {
  const totalPercent = before.all && after.all && loadBetween(before.all, after.all);
  const threads: ThreadLoad[] = [];
  for (const [index, times] of after.threads) {
    const earlier = before.threads.get(index);
    const percent = earlier && loadBetween(earlier, times);
    if (percent !== undefined && percent !== null) threads.push({ index, percent });
  }
  threads.sort((a, b) => a.index - b.index);
  return { totalPercent, threads };
}

/**
 * A reader that keeps the previous sample.
 * @returns a function that takes the current text of `/proc/stat` (null when it could not be read) and gives the
 *   load since the previous readable sample; null on the first sample, when the text could not be read or has no
 *   CPU line. An unreadable text keeps the previous sample, so the next load spans the gap.
 */
export function createCpuLoadReader(): (text: string | null) => CpuLoad | null {
  let previous: ProcStatSample | null = null;
  return (text) => {
    if (text === null) return null;
    const sample = parseProcStat(text);
    if (sample.all === null && sample.threads.size === 0) return null;
    const load = previous && cpuLoad(previous, sample);
    previous = sample;
    return load;
  };
}
