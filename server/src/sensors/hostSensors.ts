/**
 * The host's sensors at one moment: runs every reader over the injected file
 * access and keeps the readers that need a previous reading (CPU load, RAPL energy, network counters) across calls.
 * Every reader probes what exists and gives nothing otherwise, so a missing sensor never fails the snapshot.
 */

import type { SysfsReader } from "../display/sysfsPorts";
import type { HostSnapshot } from "./lhmTree";
import { parseCpuInfo, readCpuTopology } from "./readers/cpuInfo";
import { readCpuClocks } from "./readers/cpufreq";
import { readDrives } from "./readers/drives";
import type { StatfsLike } from "./readers/drives";
import { readDrmGpus } from "./readers/drmGpus";
import { readHwmon } from "./readers/hwmon";
import { createMountedNetworkReader, createNetworkReader } from "./readers/network";
import { createNvidiaReader } from "./readers/nvidiaSmi";
import type { RunForOutput } from "./readers/nvidiaSmi";
import { parseMeminfo } from "./readers/procMeminfo";
import { createCpuLoadReader } from "./readers/procStat";
import { createRaplReader } from "./readers/rapl";

/** What the sensors need from the process. */
export interface HostSensorDeps {
  /** Reads sysfs and the text files of /proc (trimmed text, null when unreadable). */
  readonly sys: SysfsReader;
  /** `statfs` of a path, null when it fails. */
  readonly statfs: (path: string) => StatfsLike | null;
  /** Runs `nvidia-smi`. */
  readonly runForOutput: RunForOutput;
  /** A monotonic clock in milliseconds. */
  readonly now: () => number;
  /** The name of the computer node. */
  readonly hostname: () => string;
  /**
   * Whether the container shares the host's network (`HOST_NETWORK=true`): then `/proc/net/dev` shows the host's
   * adapters; otherwise only the adapters mounted under `/hostnet` are read.
   */
  readonly hostNetwork: boolean;
}

/** The host's sensors. */
export interface HostSensors {
  /** Read every sensor. */
  snapshot(): Promise<HostSnapshot>;
}

/**
 * Create the sensors.
 * @param deps the process access
 * @returns the sensors; their stateful readers start with their first snapshot
 */
export function createHostSensors(deps: HostSensorDeps): HostSensors {
  const { sys } = deps;
  const readLoad = createCpuLoadReader();
  const readPower = createRaplReader(sys, deps.now);
  const readNetwork = createNetworkReader(sys, deps.now);
  const readMountedNetwork = createMountedNetworkReader(sys, deps.now);
  const readNvidia = createNvidiaReader(deps.runForOutput, deps.now);
  // The CPU's name and cores do not change while the container runs.
  const identity = parseCpuInfo(sys.readText("/proc/cpuinfo"));
  const topology = readCpuTopology(sys);
  return {
    snapshot: async () => {
      const nvidia = await readNvidia();
      return {
        hostname: deps.hostname(),
        cpu: {
          identity,
          load: readLoad(sys.readText("/proc/stat")),
          clocks: readCpuClocks(sys),
          topology,
          power: readPower(),
        },
        memory: parseMeminfo(sys.readText("/proc/meminfo") ?? ""),
        hwmon: readHwmon(sys),
        gpus: [...nvidia, ...readDrmGpus(sys)],
        drives: readDrives({ sys, statfs: deps.statfs }, sys.readText("/proc/self/mountinfo")),
        network: deps.hostNetwork ? readNetwork(sys.readText("/proc/net/dev")) : readMountedNetwork(),
      };
    },
  };
}
