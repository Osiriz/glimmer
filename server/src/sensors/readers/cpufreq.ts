/**
 * CPU clocks from sysfs (`/sys/devices/system/cpu/cpu<n>/cpufreq/scaling_cur_freq`). The file holds the
 * current clock of one logical CPU in kHz and is readable without privileges; sysfs shows the host's CPUs in the
 * container. A CPU without cpufreq (offline, or a kernel without a cpufreq driver, as in some virtual machines)
 * gives nothing.
 */

import type { SysfsReader } from "../../display/sysfsPorts";

/** The clock of one logical CPU. */
export interface CpuClock {
  /** The kernel index (`cpu3` → 3). */
  readonly index: number;
  /** The current clock in MHz. */
  readonly mhz: number;
}

const CPU_DIR = "/sys/devices/system/cpu";
const CPU_ENTRY = /^cpu(\d+)$/;
const KHZ = /^\d{1,10}$/;
/** The largest CPU count a Linux kernel can be built for (NR_CPUS). */
const MAX_THREADS = 8192;

/**
 * Read the current clock of every logical CPU.
 * @param sys the sysfs access
 * @returns the clocks ascending by index; CPUs without a readable, non-zero clock are left out
 */
export function readCpuClocks(sys: Pick<SysfsReader, "readText" | "list">): CpuClock[] {
  const indexes = sys
    .list(CPU_DIR)
    .flatMap((name) => {
      const digits = CPU_ENTRY.exec(name)?.[1];
      return digits === undefined || Number(digits) >= MAX_THREADS ? [] : [Number(digits)];
    })
    .toSorted((a, b) => a - b);
  return indexes.flatMap((index) => {
    const text = sys.readText(`${CPU_DIR}/cpu${index}/cpufreq/scaling_cur_freq`);
    if (text === null || !KHZ.test(text) || Number(text) === 0) return [];
    return [{ index, mhz: Number(text) / 1000 }];
  });
}
