/**
 * CPU package power from RAPL (`/sys/class/powercap/intel-rapl:<n>`). Each
 * top-level zone is one CPU package (`name` is `package-<n>`; AMD Zen uses the same interface). `energy_uj` counts
 * microjoules and wraps at `max_energy_range_uj`; power needs two readings, so the reader keeps the previous one and
 * its first answer has no power.
 *
 * Docker masks these files (the zones are listed, their files are missing), and compose.yaml does not lift the
 * mask (no `systempaths=unconfined`), so on most hosts this reader gives nothing and the power fields stay empty.
 */

import type { SysfsReader } from "../../display/sysfsPorts";

/** The power of one CPU package. */
export interface PackagePower {
  /** The package number (`intel-rapl:1` → 1). */
  readonly index: number;
  readonly watts: number;
}

/** One energy reading of a package. */
interface EnergySample {
  readonly microjoules: number;
  /** When it was read, in milliseconds of the injected clock. */
  readonly at: number;
}

const POWERCAP_DIR = "/sys/class/powercap";
/** Top-level zones only; `intel-rapl:0:1` and the like are sub-zones (core, uncore, dram). */
const PACKAGE_ZONE = /^intel-rapl:(\d+)$/;
const PACKAGE_NAME = /^package-\d+$/;
const COUNTER = /^\d{1,15}$/;
/** More packages than any board has. */
const MAX_PACKAGES = 16;

/**
 * Parse a counter file.
 * @param text the trimmed file content
 * @returns the number, or null when missing or no counter
 */
function counter(text: string | null): number | null {
  return text !== null && COUNTER.test(text) ? Number(text) : null;
}

/**
 * The energy used between two readings, over one wrap of the counter.
 * @param before the earlier reading in µJ
 * @param after the later reading in µJ
 * @param range the counter's range in µJ, null when unknown
 * @returns the energy in µJ, or null when the counter went back and its range is unknown
 */
export function energyBetween(before: number, after: number, range: number | null): number | null {
  if (after >= before) return after - before;
  return range === null || range < before ? null : range - before + after;
}

/**
 * A reader that keeps the previous energy reading of each package.
 * @param sys the sysfs access
 * @param now a monotonic clock in milliseconds (`performance.now`)
 * @returns a function that reads every package and gives the power since its previous reading; a package read for
 *   the first time, or whose files cannot be read, is left out
 */
export function createRaplReader(
  sys: Pick<SysfsReader, "readText" | "list">,
  now: () => number,
): () => PackagePower[] {
  const previous = new Map<number, EnergySample>();
  return () => {
    const at = now();
    const zones = sys
      .list(POWERCAP_DIR)
      .flatMap((name) => {
        const digits = PACKAGE_ZONE.exec(name)?.[1];
        return digits === undefined ? [] : [Number(digits)];
      })
      .toSorted((a, b) => a - b)
      .slice(0, MAX_PACKAGES);
    return zones.flatMap((index) => {
      const folder = `${POWERCAP_DIR}/intel-rapl:${index}`;
      const name = sys.readText(`${folder}/name`);
      const microjoules = counter(sys.readText(`${folder}/energy_uj`));
      if (name === null || !PACKAGE_NAME.test(name) || microjoules === null) return [];
      const before = previous.get(index);
      previous.set(index, { microjoules, at });
      if (before === undefined || at <= before.at) return [];
      const energy = energyBetween(
        before.microjoules,
        microjoules,
        counter(sys.readText(`${folder}/max_energy_range_uj`)),
      );
      // µJ per ms is mW.
      return energy === null ? [] : [{ index, watts: energy / (at - before.at) / 1000 }];
    });
  };
}
