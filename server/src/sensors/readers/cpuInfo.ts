/**
 * What the CPU is (`/proc/cpuinfo`) and which logical CPUs share a core (`/sys/devices/system/cpu/cpu<n>/topology`).
 * The name and the maker give the LHM node its name and id (`/intelcpu/0`,
 * `/amdcpu/0`, `/cpu/0`); the topology lets the tree name the threads of a core like LibreHardwareMonitor does
 * ("CPU Core #2 Thread #1") and count the cores, not the threads.
 */

import type { SysfsReader } from "../../display/sysfsPorts";

/** Who made the CPU, as far as the LHM ids care. */
export type CpuVendor = "intel" | "amd" | "other";

/** The CPU's name and maker. */
export interface CpuIdentity {
  /** The model name, e.g. `Intel(R) Example`; a generic name when the kernel gives none (many ARM boards). */
  readonly name: string;
  readonly vendor: CpuVendor;
}

/** The core of a logical CPU: package and core id (unique together). */
export type CoreKey = string;

const CPU_DIR = "/sys/devices/system/cpu";
const CPU_ENTRY = /^cpu(\d+)$/;
const SMALL_NUMBER = /^\d{1,6}$/;
/** The name an LHM card would show for a CPU without a model name. */
const GENERIC_NAME = "CPU";
const MAX_NAME = 64;
/** The largest CPU count a Linux kernel can be built for (NR_CPUS). */
const MAX_THREADS = 8192;

/**
 * Read the name and maker from `/proc/cpuinfo` (the first value of each key counts).
 * @param text the file's content, null when it could not be read
 * @returns the identity; a generic name and "other" when the keys are missing
 */
export function parseCpuInfo(text: string | null): CpuIdentity {
  const values = new Map<string, string>();
  for (const line of (text ?? "").split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim();
    const value = line
      .slice(colon + 1)
      .trim()
      .replaceAll(/[^\x20-\x7e]/g, "");
    if (!values.has(key) && value !== "") values.set(key, value);
  }
  const vendorId = values.get("vendor_id");
  const vendor: CpuVendor =
    vendorId === "GenuineIntel" ? "intel" : vendorId === "AuthenticAMD" ? "amd" : "other";
  const name = (values.get("model name") ?? GENERIC_NAME).replaceAll(/\s+/g, " ").slice(0, MAX_NAME);
  return { name, vendor };
}

/**
 * Read which core every logical CPU belongs to.
 * @param sys the sysfs access
 * @returns the core of each logical CPU by kernel index; a CPU without readable topology gets a core of its own
 */
export function readCpuTopology(sys: Pick<SysfsReader, "readText" | "list">): ReadonlyMap<number, CoreKey> {
  const cores = new Map<number, CoreKey>();
  const indexes = sys
    .list(CPU_DIR)
    .flatMap((name) => {
      const digits = CPU_ENTRY.exec(name)?.[1];
      return digits === undefined || Number(digits) >= MAX_THREADS ? [] : [Number(digits)];
    })
    .toSorted((a, b) => a - b);
  for (const index of indexes) {
    const folder = `${CPU_DIR}/cpu${index}/topology`;
    const pkg = sys.readText(`${folder}/physical_package_id`);
    const core = sys.readText(`${folder}/core_id`);
    const known = pkg !== null && core !== null && SMALL_NUMBER.test(pkg) && SMALL_NUMBER.test(core);
    cores.set(index, known ? `${pkg}:${core}` : `thread:${index}`);
  }
  return cores;
}
