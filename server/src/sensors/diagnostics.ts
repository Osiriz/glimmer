/**
 * The diagnostics download (`/api/diagnostics`): the raw `/proc` and `/sys`
 * excerpts the sensor readers use, plus the tree they built, so that a user of other hardware can send them as test
 * data. Anonymized: no host name (the computer node is "host"), no drive folder names (`drive1`, `drive2`, ...), no
 * mount sources (they can name a NAS), no MAC addresses and no serial numbers (those files are never read).
 */

import type { SysfsReader } from "../display/sysfsPorts";
import type { HostSensors } from "./hostSensors";
import { buildHostTree } from "./lhmTree";
import type { HostSnapshot } from "./lhmTree";
import { HOSTFS_DIR } from "./readers/drives";
import type { StatfsLike } from "./readers/drives";
import { HOSTNET_DIR } from "./readers/network";
import { NVIDIA_ARGS } from "./readers/nvidiaSmi";
import type { RunForOutput } from "./readers/nvidiaSmi";

/** What the diagnostics need. */
export interface DiagnosticsDeps {
  readonly sys: SysfsReader;
  readonly statfs: (path: string) => StatfsLike | null;
  readonly runForOutput: RunForOutput;
  readonly sensors: HostSensors;
  readonly hostNetwork: boolean;
  readonly version: string;
}

/** Sensor files of a hwmon chip (no `_max`, `_crit` and the like: thresholds are no readings). */
const HWMON_FILE = /^(temp|fan|in|power|freq|curr|energy)\d{1,3}_(input|label|average)$/;
/** The files of a DRM device folder the GPU reader uses. */
const DRM_FILES = ["vendor", "device", "gpu_busy_percent", "mem_info_vram_used", "mem_info_vram_total"];
/** Bounds, so that a strange host does not make a huge download. */
const MAX_ENTRIES = 256;
const MAX_TEXT = 64 * 1024;

/**
 * Text, shortened to the bound.
 * @param text the text, null when unreadable
 * @returns the bounded text, or null
 */
function bounded(text: string | null): string | null {
  return text === null ? null : text.slice(0, MAX_TEXT);
}

/**
 * The entries of a folder that match a pattern, bounded and sorted.
 * @param sys the sysfs access
 * @param folder the folder
 * @param pattern the names to keep
 * @returns the names
 */
function entries(sys: SysfsReader, folder: string, pattern: RegExp): string[] {
  return sys
    .list(folder)
    .filter((name) => pattern.test(name))
    .toSorted((a, b) => a.localeCompare(b, "en", { numeric: true }))
    .slice(0, MAX_ENTRIES);
}

/**
 * Read files of a folder into a record.
 * @param sys the sysfs access
 * @param folder the folder
 * @param names the file names
 * @returns the contents by name; unreadable files are null
 */
function files(sys: SysfsReader, folder: string, names: readonly string[]): Record<string, string | null> {
  return Object.fromEntries(names.map((name) => [name, bounded(sys.readText(`${folder}/${name}`))]));
}

/**
 * The hwmon chips with their sensor files.
 * @param sys the sysfs access
 * @returns the chips by name
 */
function hwmonExcerpt(sys: SysfsReader): Record<string, unknown> {
  return Object.fromEntries(
    entries(sys, "/sys/class/hwmon", /^hwmon\d+$/).map((chip) => {
      const folder = `/sys/class/hwmon/${chip}`;
      return [
        chip,
        {
          name: bounded(sys.readText(`${folder}/name`)),
          device: sys.realpath(`${folder}/device`),
          files: files(sys, folder, entries(sys, folder, HWMON_FILE)),
          deviceFiles: files(sys, `${folder}/device`, entries(sys, `${folder}/device`, HWMON_FILE)),
        },
      ];
    }),
  );
}

/**
 * The DRM cards with the files the GPU reader uses.
 * @param sys the sysfs access
 * @returns the cards by name
 */
function drmExcerpt(sys: SysfsReader): Record<string, unknown> {
  return Object.fromEntries(
    entries(sys, "/sys/class/drm", /^card\d+$/).map((card) => {
      const folder = `/sys/class/drm/${card}`;
      const hwmon = entries(sys, `${folder}/device/hwmon`, /^hwmon\d+$/)[0];
      const hwmonFolder = `${folder}/device/hwmon/${hwmon}`;
      return [
        card,
        {
          files: files(sys, `${folder}/device`, DRM_FILES),
          gtCurFreqMhz: bounded(sys.readText(`${folder}/gt_cur_freq_mhz`)),
          xeActFreq: bounded(sys.readText(`${folder}/device/tile0/gt0/freq0/act_freq`)),
          hwmon: hwmon === undefined ? null : files(sys, hwmonFolder, entries(sys, hwmonFolder, HWMON_FILE)),
        },
      ];
    }),
  );
}

/**
 * The logical CPUs with clock and topology.
 * @param sys the sysfs access
 * @returns the CPUs by name
 */
function cpuExcerpt(sys: SysfsReader): Record<string, unknown> {
  const base = "/sys/devices/system/cpu";
  return Object.fromEntries(
    entries(sys, base, /^cpu\d+$/).map((cpu) => [
      cpu,
      {
        ...files(sys, `${base}/${cpu}/cpufreq`, ["scaling_cur_freq"]),
        ...files(sys, `${base}/${cpu}/topology`, ["physical_package_id", "core_id"]),
      },
    ]),
  );
}

/**
 * The RAPL zones: their names and whether the energy can be read (Docker masks it).
 * @param sys the sysfs access
 * @returns the zones by name
 */
function powercapExcerpt(sys: SysfsReader): Record<string, unknown> {
  const base = "/sys/class/powercap";
  return Object.fromEntries(
    entries(sys, base, /^intel-rapl(:\d+){1,2}$/).map((zone) => [
      zone,
      files(sys, `${base}/${zone}`, ["name", "energy_uj", "max_energy_range_uj"]),
    ]),
  );
}

/**
 * The network adapters: physical or not and the link speed (no addresses).
 * @param sys the sysfs access
 * @returns the adapters by name
 */
function netExcerpt(sys: SysfsReader): Record<string, unknown> {
  const base = "/sys/class/net";
  return Object.fromEntries(
    entries(sys, base, /^[\w.@-]{1,15}$/).map((name) => [
      name,
      {
        physical: sys.exists(`${base}/${name}/device`),
        speed: bounded(sys.readText(`${base}/${name}/speed`)),
      },
    ]),
  );
}

/**
 * The adapters mounted under `/hostnet`: the files the reader uses, null where one cannot be read (a folder that is
 * no mount, or an old image without the reader). Adapter names are no secret: `sys.net` lists them too.
 * @param sys the sysfs access
 * @returns the mounts by name
 */
function hostnetExcerpt(sys: SysfsReader): Record<string, unknown> {
  return Object.fromEntries(
    entries(sys, HOSTNET_DIR, /^[\w.@-]{1,15}$/).map((name) => [
      name,
      {
        ...files(sys, `${HOSTNET_DIR}/${name}/statistics`, ["rx_bytes", "tx_bytes"]),
        ...files(sys, `${HOSTNET_DIR}/${name}`, ["speed"]),
      },
    ]),
  );
}

/**
 * The first values of the CPU keys of `/proc/cpuinfo` (the flags and the per-CPU blocks are left out).
 * @param text the file's content
 * @returns the keys and values
 */
function cpuinfoExcerpt(text: string | null): Record<string, string> {
  const keep = new Set([
    "vendor_id",
    "cpu family",
    "model",
    "model name",
    "stepping",
    "Hardware",
    "CPU part",
  ]);
  const result: Record<string, string> = {};
  for (const line of (text ?? "").split(/\r?\n/)) {
    const colon = line.indexOf(":");
    const key = line.slice(0, colon).trim();
    if (colon > 0 && keep.has(key) && !(key in result))
      result[key] = line
        .slice(colon + 1)
        .trim()
        .slice(0, 128);
  }
  return result;
}

/**
 * The mounts under `/hostfs` with their device numbers and file system types, the folder names replaced.
 * @param text the content of `/proc/self/mountinfo`
 * @param alias gives the anonymous name of a folder
 * @returns one line per mount: `<alias> <major:minor> <type>`
 */
function mountExcerpt(text: string | null, alias: (name: string) => string): string[] {
  const lines: string[] = [];
  for (const line of (text ?? "").split(/\r?\n/)) {
    const fields = line.trim().split(" ");
    const name = fields[4]?.startsWith(`${HOSTFS_DIR}/`) ? fields[4].slice(HOSTFS_DIR.length + 1) : undefined;
    const separator = fields.indexOf("-");
    if (name === undefined || separator < 0) continue;
    lines.push(`${alias(name)} ${fields[2]} ${fields[separator + 1]}`);
  }
  return lines;
}

/**
 * Collect the diagnostics.
 * @param deps the process access and the sensors
 * @returns the report (plain data, ready for JSON)
 */
export async function collectDiagnostics(deps: DiagnosticsDeps): Promise<Record<string, unknown>> {
  const { sys } = deps;
  const names = sys
    .list(HOSTFS_DIR)
    .toSorted((a, b) => a.localeCompare(b, "en"))
    .slice(0, MAX_ENTRIES);
  const aliases = new Map(names.map((name, index) => [name, `drive${index + 1}`]));
  const alias = (name: string): string => aliases.get(name) ?? "other";
  let nvidia: string;
  try {
    nvidia = (await deps.runForOutput("nvidia-smi", NVIDIA_ARGS)).slice(0, MAX_TEXT);
  } catch (error) {
    nvidia = `not available (${String((error as { code?: unknown }).code ?? "error")})`;
  }
  const snapshot: HostSnapshot = await deps.sensors.snapshot();
  const anonymous: HostSnapshot = {
    ...snapshot,
    hostname: "host",
    drives: snapshot.drives.map((drive) => Object.assign({}, drive, { name: alias(drive.name) })),
  };
  return {
    version: deps.version,
    hostNetwork: deps.hostNetwork,
    kernel: bounded(sys.readText("/proc/sys/kernel/osrelease")),
    proc: {
      stat: (sys.readText("/proc/stat") ?? "")
        .split(/\r?\n/)
        .filter((line) => line.startsWith("cpu"))
        .slice(0, MAX_ENTRIES),
      meminfo: bounded(sys.readText("/proc/meminfo")),
      cpuinfo: cpuinfoExcerpt(sys.readText("/proc/cpuinfo")),
      netDev: bounded(sys.readText("/proc/net/dev")),
      hostfsMounts: mountExcerpt(sys.readText("/proc/self/mountinfo"), alias),
    },
    sys: {
      cpu: cpuExcerpt(sys),
      hwmon: hwmonExcerpt(sys),
      drm: drmExcerpt(sys),
      powercap: powercapExcerpt(sys),
      net: netExcerpt(sys),
    },
    hostnet: hostnetExcerpt(sys),
    hostfs: names.map((name) => ({ name: alias(name), statfs: deps.statfs(`${HOSTFS_DIR}/${name}`) })),
    nvidiaSmi: nvidia,
    tree: buildHostTree(anonymous),
  };
}
