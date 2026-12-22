/**
 * Memory and swap from `/proc/meminfo`. The file shows the host's
 * memory in the container in every network mode. The reading of the file is injected; this module only
 * parses text.
 *
 * The values follow LibreHardwareMonitor's "Total Memory" node, which the LHM card reads: used is what is not
 * available (MemTotal − MemAvailable, the "used" of `free` since procps 3.3.10 counts the same way), sizes are in
 * GB of 1024³ bytes (the card's canonical unit for Data). Swap stands in for LHM's "Virtual Memory" node.
 */

/** The fill level of one memory kind. */
export interface MemoryReading {
  /** In use, in GB (1024³ bytes). */
  readonly usedGb: number;
  /** Still available, in GB (1024³ bytes). */
  readonly availableGb: number;
  /** used of the total in percent, 0 to 100. */
  readonly percent: number;
}

/** The memory of the host. */
export interface HostMemory {
  /** The RAM, null when MemTotal or MemAvailable is missing (kernels before 3.14). */
  readonly ram: MemoryReading | null;
  /** The swap, null when the host has none or the lines are missing. */
  readonly swap: MemoryReading | null;
}

/** `Key:   1234 kB`; keys may hold parentheses (`Active(anon)`). Lines without the kB unit are counts, not sizes. */
const SIZE_LINE = /^([\w()]+):\s+(\d+) kB$/;
const KB_PER_GB = 1024 * 1024;

/**
 * Read the sizes of `/proc/meminfo`. Of a key that appears twice the first counts.
 * @param text the file's content
 * @returns the sizes in kB by key
 */
function parseSizes(text: string): ReadonlyMap<string, number> {
  const sizes = new Map<string, number>();
  for (const line of text.split("\n")) {
    const match = SIZE_LINE.exec(line.trim());
    if (!match) continue;
    const [, key = "", digits = ""] = match;
    const value = Number(digits);
    if (!sizes.has(key) && Number.isSafeInteger(value)) sizes.set(key, value);
  }
  return sizes;
}

/**
 * The fill level from a total and the free part.
 * @param totalKb the total in kB (undefined when missing)
 * @param freeKb the free part in kB (undefined when missing); more than the total counts as the total
 * @returns the reading, or null when a value is missing or the total is 0
 */
function reading(totalKb: number | undefined, freeKb: number | undefined): MemoryReading | null {
  if (totalKb === undefined || freeKb === undefined || totalKb === 0) return null;
  const free = Math.min(freeKb, totalKb);
  const used = totalKb - free;
  return { usedGb: used / KB_PER_GB, availableGb: free / KB_PER_GB, percent: (100 * used) / totalKb };
}

/**
 * Parse `/proc/meminfo`.
 * @param text the file's content
 * @returns RAM and swap; each null when its lines are missing
 */
export function parseMeminfo(text: string): HostMemory {
  const sizes = parseSizes(text);
  return {
    ram: reading(sizes.get("MemTotal"), sizes.get("MemAvailable")),
    swap: reading(sizes.get("SwapTotal"), sizes.get("SwapFree")),
  };
}
