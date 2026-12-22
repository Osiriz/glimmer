/**
 * The host's sensors as a LibreHardwareMonitor `data.json` tree.
 * The exe's LHM source reads it unchanged (`parseLhmTree`, `buildLhmStatus`), so the names and units are the ones
 * that code picks: numeric `RawValue`s in °C, %, MHz, W, GB (Data), MB (SmallData) and B/s (Throughput).
 *
 * Mapping:
 * - CPU (`/intelcpu/0`, `/amdcpu/0`, `/cpu/0`): load total and per thread ("CPU Core #2", with SMT "CPU Core #2
 *   Thread #1"), a clock per core ("Core #2", the first thread's), the temperature of coretemp ("CPU Package",
 *   "CPU Core #n", "Core Average"), k10temp/zenpower ("Core (Tctl/Tdie)", "CCD1 (Tdie)") or an ARM thermal chip
 *   ("CPU Package"), and the power of all RAPL packages together ("Package"). One CPU node for all packages.
 * - RAM (`/ram`) and swap as virtual memory (`/vram`): "Memory Used", "Memory Available", load "Memory".
 * - GPUs (`/nvidiagpu/n`, `/atigpu/n`, `/intelgpu/n`): the names of appendix A; missing values are left out.
 * - Drives (`/storage/n`): "Total Space", "Free Space", load "Used Space", and the temperature of the `nvme` or
 *   `drivetemp` chip whose device holds the drive's block device ("Composite Temperature" or "Temperature").
 * - Network (`/nic/n`): "Download Speed", "Upload Speed", "Data Downloaded", "Data Uploaded", load
 *   "Network Utilization" (the busier direction of the link speed: Ethernet is full duplex).
 */

import type { CoreKey, CpuIdentity } from "./readers/cpuInfo";
import type { CpuClock } from "./readers/cpufreq";
import type { HostDrive } from "./readers/drives";
import type { HostGpu } from "./readers/hostGpu";
import type { HwmonChip } from "./readers/hwmon";
import type { NetworkAdapter } from "./readers/network";
import type { CpuLoad } from "./readers/procStat";
import type { HostMemory, MemoryReading } from "./readers/procMeminfo";
import type { PackagePower } from "./readers/rapl";

/** Everything the readers found at one moment. */
export interface HostSnapshot {
  /** The name of the computer node. */
  readonly hostname: string;
  readonly cpu: {
    readonly identity: CpuIdentity;
    /** Null on the first reading. */
    readonly load: CpuLoad | null;
    readonly clocks: readonly CpuClock[];
    readonly topology: ReadonlyMap<number, CoreKey>;
    readonly power: readonly PackagePower[];
  };
  readonly memory: HostMemory;
  readonly hwmon: readonly HwmonChip[];
  readonly gpus: readonly HostGpu[];
  readonly drives: readonly HostDrive[];
  /** Empty without the host network. */
  readonly network: readonly NetworkAdapter[];
}

/** A sensor before it gets its ids. */
interface SensorDraft {
  readonly type: string;
  readonly name: string;
  readonly value: number | null;
}

/** A hardware node before it gets its ids. */
interface HardwareDraft {
  readonly id: string;
  readonly name: string;
  readonly sensors: readonly SensorDraft[];
}

/** A node of `data.json`. */
export interface LhmJsonNode {
  readonly id: number;
  readonly Text: string;
  readonly Children: readonly LhmJsonNode[];
  readonly HardwareId?: string;
  readonly SensorId?: string;
  readonly Type?: string;
  readonly RawValue?: number;
}

/** The order of the type groups below a hardware node (as LibreHardwareMonitor shows them). */
const TYPE_ORDER = ["Clock", "Temperature", "Load", "Power", "Data", "SmallData", "Throughput"];
const BYTES_PER_GB = 1024 ** 3;
/** Chip names of ARM boards whose only temperature is the SoC's. */
const ARM_CPU_CHIPS = new Set(["cpu_thermal", "cpu-thermal", "soc_thermal", "soc-thermal"]);

/**
 * The cores of the CPU in the order of their first thread, with the threads of each.
 * @param threads the kernel indexes of the logical CPUs seen
 * @param topology the core of each logical CPU
 * @returns the thread indexes of each core, ascending
 */
function groupCores(threads: readonly number[], topology: ReadonlyMap<number, CoreKey>): number[][] {
  const cores = new Map<CoreKey, number[]>();
  for (const index of threads.toSorted((a, b) => a - b)) {
    const key = topology.get(index) ?? `thread:${index}`;
    const members = cores.get(key);
    if (members) members.push(index);
    else cores.set(key, [index]);
  }
  return [...cores.values()];
}

/**
 * The CPU temperatures of the hwmon chips.
 * @param chips the hwmon chips
 * @returns the sensors (coretemp of the first package, k10temp/zenpower, or an ARM SoC chip)
 */
function cpuTemperatures(chips: readonly HwmonChip[]): SensorDraft[] {
  const coretemp = chips.find((chip) => chip.name === "coretemp");
  if (coretemp) {
    const sensors: SensorDraft[] = [];
    const cores: number[] = [];
    for (const temp of coretemp.temperatures) {
      const core = /^Core (\d+)$/.exec(temp.label ?? "")?.[1];
      if (/^Package id \d+$/.test(temp.label ?? "")) {
        sensors.push({ type: "Temperature", name: "CPU Package", value: temp.celsius });
      } else if (core !== undefined) {
        sensors.push({ type: "Temperature", name: `CPU Core #${Number(core) + 1}`, value: temp.celsius });
        cores.push(temp.celsius);
      }
    }
    if (cores.length > 0) {
      const average = cores.reduce((sum, value) => sum + value, 0) / cores.length;
      sensors.push({ type: "Temperature", name: "Core Average", value: average });
    }
    return sensors;
  }
  const amd = chips.find((chip) => chip.name === "k10temp" || chip.name === "zenpower");
  if (amd) {
    const byLabel = new Map(amd.temperatures.map((temp) => [temp.label, temp.celsius]));
    const die = byLabel.get("Tdie") ?? byLabel.get("Tctl");
    const sensors: SensorDraft[] =
      die === undefined ? [] : [{ type: "Temperature", name: "Core (Tctl/Tdie)", value: die }];
    for (const temp of amd.temperatures) {
      const ccd = /^Tccd(\d+)$/.exec(temp.label ?? "")?.[1];
      if (ccd !== undefined)
        sensors.push({ type: "Temperature", name: `CCD${ccd} (Tdie)`, value: temp.celsius });
    }
    return sensors;
  }
  const arm = chips.find((chip) => chip.name !== null && ARM_CPU_CHIPS.has(chip.name));
  const first = arm?.temperatures[0];
  return first === undefined ? [] : [{ type: "Temperature", name: "CPU Package", value: first.celsius }];
}

/**
 * The CPU node.
 * @param snapshot the readings
 * @returns the hardware
 */
function cpuNode(snapshot: HostSnapshot): HardwareDraft {
  const { identity, load, clocks, topology, power } = snapshot.cpu;
  const threadLoads = new Map(load?.threads.map((thread) => [thread.index, thread.percent]));
  const clockOf = new Map(clocks.map((clock) => [clock.index, clock.mhz]));
  const threads = [...new Set([...topology.keys(), ...threadLoads.keys(), ...clockOf.keys()])];
  const cores = groupCores(threads, topology);
  const sensors: SensorDraft[] = [{ type: "Load", name: "CPU Total", value: load?.totalPercent ?? null }];
  cores.forEach((members, core) => {
    members.forEach((index, thread) => {
      const name =
        members.length > 1 ? `CPU Core #${core + 1} Thread #${thread + 1}` : `CPU Core #${core + 1}`;
      sensors.push({ type: "Load", name, value: threadLoads.get(index) ?? null });
    });
    const clock = members.map((index) => clockOf.get(index)).find((mhz) => mhz !== undefined);
    if (clock !== undefined) sensors.push({ type: "Clock", name: `Core #${core + 1}`, value: clock });
  });
  sensors.push(...cpuTemperatures(snapshot.hwmon));
  if (power.length > 0) {
    sensors.push({ type: "Power", name: "Package", value: power.reduce((sum, item) => sum + item.watts, 0) });
  }
  const prefix = identity.vendor === "intel" ? "intelcpu" : identity.vendor === "amd" ? "amdcpu" : "cpu";
  return { id: `/${prefix}/0`, name: identity.name, sensors };
}

/**
 * A memory node.
 * @param id the hardware id
 * @param name the node's name
 * @param memory the reading
 * @returns the hardware
 */
function memoryNode(id: string, name: string, memory: MemoryReading): HardwareDraft {
  return {
    id,
    name,
    sensors: [
      { type: "Load", name: "Memory", value: memory.percent },
      { type: "Data", name: "Memory Used", value: memory.usedGb },
      { type: "Data", name: "Memory Available", value: memory.availableGb },
    ],
  };
}

/**
 * A GPU node.
 * @param gpu the GPU
 * @returns the hardware
 */
function gpuNode(gpu: HostGpu): HardwareDraft {
  const prefix = { nvidia: "nvidiagpu", amd: "atigpu", intel: "intelgpu" }[gpu.maker];
  return {
    id: `/${prefix}/${gpu.index}`,
    name: gpu.name,
    sensors: [
      { type: "Load", name: "GPU Core", value: gpu.loadPercent },
      { type: "Temperature", name: "GPU Core", value: gpu.tempC },
      { type: "Temperature", name: "GPU Hot Spot", value: gpu.hotSpotC },
      { type: "Temperature", name: "GPU Memory", value: gpu.memTempC },
      { type: "SmallData", name: "GPU Memory Used", value: gpu.memUsedMb },
      { type: "SmallData", name: "GPU Memory Total", value: gpu.memTotalMb },
      { type: "Power", name: "GPU Package", value: gpu.powerW },
      { type: "Clock", name: "GPU Core", value: gpu.clockMhz },
      { type: "Clock", name: "GPU Memory", value: gpu.memClockMhz },
    ],
  };
}

/**
 * The temperature of a drive: the first `Composite` (NVMe) or the first value of the chip that holds its device.
 * @param drive the drive
 * @param chips the hwmon chips
 * @returns the sensor, or null when no chip belongs to the drive
 */
function driveTemperature(drive: HostDrive, chips: readonly HwmonChip[]): SensorDraft | null {
  const device = drive.device;
  if (device === null) return null;
  const chip = chips.find(
    (candidate) =>
      (candidate.name === "nvme" || candidate.name === "drivetemp") &&
      candidate.device !== null &&
      device.startsWith(`${candidate.device}/`),
  );
  const composite = chip?.temperatures.find((temp) => temp.label === "Composite");
  if (composite) return { type: "Temperature", name: "Composite Temperature", value: composite.celsius };
  const first = chip?.temperatures[0];
  return first === undefined ? null : { type: "Temperature", name: "Temperature", value: first.celsius };
}

/**
 * A drive node.
 * @param drive the drive
 * @param index its number
 * @param chips the hwmon chips
 * @returns the hardware
 */
function driveNode(drive: HostDrive, index: number, chips: readonly HwmonChip[]): HardwareDraft {
  const temperature = driveTemperature(drive, chips);
  return {
    id: `/storage/${index}`,
    name: drive.name,
    sensors: [
      { type: "Load", name: "Used Space", value: drive.usedPercent },
      { type: "Data", name: "Total Space", value: drive.totalGb },
      { type: "Data", name: "Free Space", value: drive.freeGb },
      ...(temperature ? [temperature] : []),
    ],
  };
}

/**
 * A network node.
 * @param adapter the adapter
 * @param index its number
 * @returns the hardware
 */
function nicNode(adapter: NetworkAdapter, index: number): HardwareDraft {
  const busier =
    adapter.downBps === null || adapter.upBps === null ? null : Math.max(adapter.downBps, adapter.upBps);
  const utilization =
    busier === null || adapter.speedMbps === null
      ? null
      : Math.min(100, (busier * 8 * 100) / (adapter.speedMbps * 1e6));
  return {
    id: `/nic/${index}`,
    name: adapter.name,
    sensors: [
      { type: "Load", name: "Network Utilization", value: utilization },
      { type: "Data", name: "Data Uploaded", value: adapter.txBytes / BYTES_PER_GB },
      { type: "Data", name: "Data Downloaded", value: adapter.rxBytes / BYTES_PER_GB },
      { type: "Throughput", name: "Upload Speed", value: adapter.upBps },
      { type: "Throughput", name: "Download Speed", value: adapter.downBps },
    ],
  };
}

/**
 * The hardware nodes of a snapshot.
 * @param snapshot the readings
 * @returns the nodes in LibreHardwareMonitor's order (CPU, memory, GPUs, drives, network)
 */
export function hostHardware(snapshot: HostSnapshot): HardwareDraft[] {
  const { ram, swap } = snapshot.memory;
  return [
    cpuNode(snapshot),
    ...(ram ? [memoryNode("/ram", "Total Memory", ram)] : []),
    ...(swap ? [memoryNode("/vram", "Virtual Memory", swap)] : []),
    ...snapshot.gpus.map(gpuNode),
    ...snapshot.drives.map((drive, index) => driveNode(drive, index, snapshot.hwmon)),
    ...snapshot.network.map(nicNode),
  ];
}

/**
 * Build the `data.json` tree: root, computer, hardware, a group per sensor type, sensors. Sensors without a value
 * are left out, and so are groups left empty.
 * @param snapshot the readings
 * @returns the root node
 */
export function buildHostTree(snapshot: HostSnapshot): LhmJsonNode {
  let nextId = 0;
  const id = (): number => nextId++;
  const rootId = id();
  const computerId = id();
  const hardware = hostHardware(snapshot).map((hw): LhmJsonNode => {
    const hardwareId = id();
    const groups = TYPE_ORDER.flatMap((type): LhmJsonNode[] => {
      const sensors = hw.sensors.filter((sensor) => sensor.type === type && sensor.value !== null);
      if (sensors.length === 0) return [];
      const groupId = id();
      return [
        {
          id: groupId,
          Text: type,
          // Each type has one group, so the position in it numbers the sensors of that type.
          Children: sensors.map((sensor, number): LhmJsonNode => ({
            id: id(),
            Text: sensor.name,
            Children: [],
            SensorId: `${hw.id}/${type.toLowerCase()}/${number}`,
            Type: type,
            RawValue: sensor.value as number,
          })),
        },
      ];
    });
    return { id: hardwareId, Text: hw.name, Children: groups, HardwareId: hw.id };
  });
  return {
    id: rootId,
    Text: "Sensor",
    Children: [{ id: computerId, Text: snapshot.hostname, Children: hardware }],
  };
}
