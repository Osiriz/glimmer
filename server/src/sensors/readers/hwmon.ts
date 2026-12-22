/**
 * Temperatures from the kernel's hardware monitoring (`/sys/class/hwmon`). Every
 * chip (`hwmon<n>`) has a driver name (`coretemp`, `k10temp`, `nvme`, `amdgpu`, `acpitz`, a Super-I/O chip, ...) and
 * `temp<n>_input` files in millidegrees Celsius, some with a `temp<n>_label`. Old drivers keep these files in the
 * chip's `device/` folder instead. This reader only collects; which chip is the CPU, a drive or a GPU is decided by
 * the tree builder (the driver name and the device path tell).
 *
 * On a small Intel host: coretemp (package and four cores), nvme (composite and two sensors), acpitz and the
 * Super-I/O chip it8613.
 */

import type { SysfsReader } from "../../display/sysfsPorts";

/** One temperature of a chip. */
export interface HwmonTemperature {
  /** The number of the file (`temp2_input` → 2). */
  readonly index: number;
  /** The label (`Package id 0`, `Core 1`, `Composite`), null when the driver gives none. */
  readonly label: string | null;
  readonly celsius: number;
}

/** One hardware monitoring chip with at least one temperature. */
export interface HwmonChip {
  /** The sysfs name, e.g. `hwmon3`. */
  readonly id: string;
  /** The driver name, null when missing or not plain text. */
  readonly name: string | null;
  /** The resolved path of the chip's device (to match an NVMe drive or a GPU), null when it has none. */
  readonly device: string | null;
  /** The temperatures ascending by index. */
  readonly temperatures: readonly HwmonTemperature[];
}

const HWMON_DIR = "/sys/class/hwmon";
const CHIP_ENTRY = /^hwmon(\d+)$/;
const TEMP_INPUT = /^temp(\d+)_input$/;
/** Millidegrees, also below zero (an outdoor or a freshly started sensor). */
const MILLIDEGREES = /^-?\d{1,9}$/;
/** Printable ASCII, as the kernel drivers write their names and labels. */
const PLAIN_TEXT = /^[\x20-\x7e]{1,64}$/;
/** More chips or temperatures than any real machine has (a large server has a few dozen of each). */
const MAX_CHIPS = 64;
const MAX_TEMPERATURES = 256;

/**
 * A name or label as plain text.
 * @param text the trimmed file content
 * @returns the text, or null when missing, too long or not printable ASCII
 */
function plainText(text: string | null): string | null {
  return text !== null && PLAIN_TEXT.test(text) ? text : null;
}

/**
 * Read the temperatures in one folder.
 * @param sys the sysfs access
 * @param folder the chip folder or its `device/` folder
 * @returns the temperatures ascending by index; unreadable ones are left out
 */
function readTemperatures(sys: Pick<SysfsReader, "readText" | "list">, folder: string): HwmonTemperature[] {
  const indexes = sys
    .list(folder)
    .flatMap((name) => {
      const digits = TEMP_INPUT.exec(name)?.[1];
      return digits === undefined ? [] : [Number(digits)];
    })
    .toSorted((a, b) => a - b)
    .slice(0, MAX_TEMPERATURES);
  return indexes.flatMap((index) => {
    const text = sys.readText(`${folder}/temp${index}_input`);
    if (text === null || !MILLIDEGREES.test(text)) return [];
    return [
      { index, label: plainText(sys.readText(`${folder}/temp${index}_label`)), celsius: Number(text) / 1000 },
    ];
  });
}

/**
 * Read every hardware monitoring chip that has a temperature.
 * @param sys the sysfs access
 * @returns the chips ascending by number
 */
export function readHwmon(sys: Pick<SysfsReader, "readText" | "list" | "realpath">): HwmonChip[] {
  const numbers = sys
    .list(HWMON_DIR)
    .flatMap((name) => {
      const digits = CHIP_ENTRY.exec(name)?.[1];
      return digits === undefined ? [] : [Number(digits)];
    })
    .toSorted((a, b) => a - b)
    .slice(0, MAX_CHIPS);
  return numbers.flatMap((number) => {
    const id = `hwmon${number}`;
    const folder = `${HWMON_DIR}/${id}`;
    const own = readTemperatures(sys, folder);
    const temperatures = own.length > 0 ? own : readTemperatures(sys, `${folder}/device`);
    if (temperatures.length === 0) return [];
    return [
      {
        id,
        name: plainText(sys.readText(`${folder}/name`)),
        device: sys.realpath(`${folder}/device`),
        temperatures,
      },
    ];
  });
}
