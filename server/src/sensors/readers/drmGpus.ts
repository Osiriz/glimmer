/**
 * AMD and Intel GPUs from sysfs (`/sys/class/drm/card<n>/device`). Nothing needs
 * `/dev/dri`: sysfs is readable in the container.
 *
 * - AMD (`amdgpu`, vendor 0x1002): load (`gpu_busy_percent`), video memory (`mem_info_vram_*`, bytes), and from the
 *   card's own hwmon chip the temperatures (`edge`, `junction`, `mem`), the power (`power1_average` or
 *   `power1_input`, µW) and the clocks (`freq1_input` sclk, `freq2_input` mclk, Hz).
 * - Intel (vendor 0x8086): only the clock (`gt_cur_freq_mhz` of i915, `tile0/gt0/freq0/act_freq` of xe); the load
 *   needs PMU access, which the container does not have. On a small Intel CPU the clock reads 0 at idle.
 *
 * NVIDIA cards (0x10de) are left to nvidia-smi. AMD and Intel are built from the kernel documentation and untested,
 * except the Intel clock (small Intel CPUs).
 */

import type { SysfsReader } from "../../display/sysfsPorts";
import type { HostGpu } from "./hostGpu";

const DRM_DIR = "/sys/class/drm";
/** `card0`, not the connectors (`card0-HDMI-A-1`) or render nodes. */
const CARD_ENTRY = /^card(\d+)$/;
const COUNTER = /^\d{1,15}$/;
const MILLIDEGREES = /^-?\d{1,9}$/;
const HWMON_ENTRY = /^hwmon\d+$/;
const AMD_VENDOR = "0x1002";
const INTEL_VENDOR = "0x8086";
/** More GPUs than one host has. */
const MAX_CARDS = 16;
const MB = 1024 * 1024;

/**
 * A non-negative counter file.
 * @param text the trimmed content
 * @returns the number, or null when missing or no counter
 */
function counter(text: string | null): number | null {
  return text !== null && COUNTER.test(text) ? Number(text) : null;
}

/**
 * A scaled counter.
 * @param text the trimmed content
 * @param divisor what to divide by
 * @returns the scaled number, or null
 */
function scaled(text: string | null, divisor: number): number | null {
  const number = counter(text);
  return number === null ? null : number / divisor;
}

/**
 * A GPU with nothing known yet.
 * @param maker the maker
 * @param index its number among the GPUs of that maker
 * @param name its name
 * @returns the GPU
 */
function emptyGpu(maker: HostGpu["maker"], index: number, name: string): HostGpu {
  return {
    maker,
    index,
    name,
    loadPercent: null,
    tempC: null,
    hotSpotC: null,
    memTempC: null,
    memUsedMb: null,
    memTotalMb: null,
    powerW: null,
    clockMhz: null,
    memClockMhz: null,
  };
}

/**
 * The temperatures of an amdgpu hwmon chip by label.
 * @param sys the sysfs access
 * @param hwmon the chip folder
 * @returns °C by label (`edge`, `junction`, `mem`)
 */
function amdTemperatures(sys: Pick<SysfsReader, "readText" | "list">, hwmon: string): Map<string, number> {
  const temps = new Map<string, number>();
  for (const name of sys.list(hwmon)) {
    const number = /^temp(\d{1,2})_input$/.exec(name)?.[1];
    if (number === undefined) continue;
    const text = sys.readText(`${hwmon}/${name}`);
    const label = sys.readText(`${hwmon}/temp${number}_label`);
    if (text !== null && label !== null && MILLIDEGREES.test(text)) temps.set(label, Number(text) / 1000);
  }
  return temps;
}

/**
 * Read an AMD card.
 * @param sys the sysfs access
 * @param device the card's device folder
 * @param index its number among the AMD GPUs
 * @returns the GPU
 */
function readAmd(sys: Pick<SysfsReader, "readText" | "list">, device: string, index: number): HostGpu {
  const hwmonName = sys.list(`${device}/hwmon`).find((name) => HWMON_ENTRY.test(name));
  const hwmon = hwmonName === undefined ? null : `${device}/hwmon/${hwmonName}`;
  const temps = hwmon === null ? new Map<string, number>() : amdTemperatures(sys, hwmon);
  const power =
    hwmon === null
      ? null
      : (sys.readText(`${hwmon}/power1_average`) ?? sys.readText(`${hwmon}/power1_input`));
  const load = counter(sys.readText(`${device}/gpu_busy_percent`));
  return {
    ...emptyGpu("amd", index, "AMD Radeon GPU"),
    loadPercent: load !== null && load <= 100 ? load : null,
    tempC: temps.get("edge") ?? null,
    hotSpotC: temps.get("junction") ?? null,
    memTempC: temps.get("mem") ?? null,
    memUsedMb: scaled(sys.readText(`${device}/mem_info_vram_used`), MB),
    memTotalMb: scaled(sys.readText(`${device}/mem_info_vram_total`), MB),
    powerW: scaled(power, 1e6),
    clockMhz: hwmon === null ? null : scaled(sys.readText(`${hwmon}/freq1_input`), 1e6),
    memClockMhz: hwmon === null ? null : scaled(sys.readText(`${hwmon}/freq2_input`), 1e6),
  };
}

/**
 * Read the AMD and Intel GPUs.
 * @param sys the sysfs access
 * @returns the GPUs in the order of their card numbers
 */
export function readDrmGpus(sys: Pick<SysfsReader, "readText" | "list">): HostGpu[] {
  const cards = sys
    .list(DRM_DIR)
    .flatMap((name) => {
      const digits = CARD_ENTRY.exec(name)?.[1];
      return digits === undefined ? [] : [Number(digits)];
    })
    .toSorted((a, b) => a - b)
    .slice(0, MAX_CARDS);
  const gpus: HostGpu[] = [];
  let amd = 0;
  let intel = 0;
  for (const card of cards) {
    const folder = `${DRM_DIR}/card${card}`;
    const device = `${folder}/device`;
    const vendor = sys.readText(`${device}/vendor`);
    if (vendor === AMD_VENDOR) {
      gpus.push(readAmd(sys, device, amd++));
    } else if (vendor === INTEL_VENDOR) {
      const clock =
        sys.readText(`${folder}/gt_cur_freq_mhz`) ?? sys.readText(`${device}/tile0/gt0/freq0/act_freq`);
      gpus.push({ ...emptyGpu("intel", intel++, "Intel Graphics"), clockMhz: counter(clock) });
    }
  }
  return gpus;
}
