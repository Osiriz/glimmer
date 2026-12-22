import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createHostSensors } from "./hostSensors";
import type { HostSensorDeps } from "./hostSensors";
import { fakeSysfs } from "./readers/fakeSysfs";

/**
 * A fixture of the readers.
 * @param name the file name in readers/fixtures/
 * @returns the text
 */
function fixture(name: string): string {
  return readFileSync(new URL(`./readers/fixtures/${name}`, import.meta.url), "utf8");
}

const NET_DEV = ["Inter-|   Receive", " face |bytes", "enp1s0: 1000 1 0 0 0 0 0 0 2000 1 0 0 0 0 0 0"].join(
  "\n",
);

/**
 * The inputs of a host with four CPUs, an NVMe drive and a wired adapter; /proc/stat is replaced by the caller.
 * @param stat the text of /proc/stat
 * @returns the file contents by path
 */
function hostFiles(stat: string): Record<string, string> {
  return {
    "/proc/stat": stat,
    "/proc/meminfo": fixture("proc-meminfo.txt"),
    "/proc/cpuinfo": "vendor_id: GenuineIntel\nmodel name: Intel(R) Example",
    "/proc/net/dev": NET_DEV,
    "/proc/self/mountinfo": "1 0 259:2 / /hostfs/Data rw - ext4 /dev/nvme0n1p2 rw",
    "/hostfs/Data/.keep": "",
    "/sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq": "800000",
    "/sys/devices/system/cpu/cpu0/topology/physical_package_id": "0",
    "/sys/devices/system/cpu/cpu0/topology/core_id": "0",
    "/sys/class/hwmon/hwmon0/name": "coretemp",
    "/sys/class/hwmon/hwmon0/temp1_input": "45000",
    "/sys/class/hwmon/hwmon0/temp1_label": "Package id 0",
    "/sys/class/net/enp1s0/device/vendor": "0x8086",
    "/sys/class/net/enp1s0/speed": "1000",
  };
}

/**
 * The deps over a fake host.
 * @param files the files
 * @param changes what differs
 * @returns the deps
 */
function deps(files: Record<string, string>, changes: Partial<HostSensorDeps> = {}): HostSensorDeps {
  return {
    sys: fakeSysfs(files) as HostSensorDeps["sys"],
    statfs: () => ({ bsize: 1024, blocks: 1000, bavail: 250 }),
    runForOutput: () => Promise.reject(Object.assign(new Error("ENOENT"), { code: "ENOENT" })),
    now: () => 0,
    hostname: () => "testhost",
    hostNetwork: true,
    ...changes,
  };
}

describe("createHostSensors", () => {
  it("runs every reader: identity, load, clocks, memory, temperatures, drives and adapters", async () => {
    const sensors = createHostSensors(deps(hostFiles(fixture("proc-stat-a.txt"))));
    const snapshot = await sensors.snapshot();
    expect(snapshot.hostname).toBe("testhost");
    expect(snapshot.cpu.identity).toEqual({ name: "Intel(R) Example", vendor: "intel" });
    expect(snapshot.cpu.load).toBeNull();
    expect(snapshot.cpu.clocks).toEqual([{ index: 0, mhz: 800 }]);
    expect(snapshot.cpu.topology.get(0)).toBe("0:0");
    expect(snapshot.cpu.power).toEqual([]);
    expect(snapshot.memory.ram?.availableGb).toBeCloseTo(28_403_512 / 1024 ** 2, 8);
    expect(snapshot.hwmon[0]?.name).toBe("coretemp");
    expect(snapshot.gpus).toEqual([]);
    expect(snapshot.drives.map((drive) => drive.name)).toEqual(["Data"]);
    expect(snapshot.network.map((adapter) => adapter.name)).toEqual(["enp1s0"]);
  });

  it("measures the load between two snapshots", async () => {
    const files = hostFiles(fixture("proc-stat-a.txt"));
    const sensors = createHostSensors(deps(files));
    await sensors.snapshot();
    files["/proc/stat"] = fixture("proc-stat-b.txt");
    const second = await sensors.snapshot();
    expect(second.cpu.load?.totalPercent).toBeCloseTo(31.75, 10);
  });

  it("reads no adapters without the host network and without a mount", async () => {
    const snapshot = await createHostSensors(deps(hostFiles(""), { hostNetwork: false })).snapshot();
    expect(snapshot.network).toEqual([]);
  });

  it("reads the adapters mounted under /hostnet without the host network, and not /proc/net/dev", async () => {
    const files = {
      ...hostFiles(""),
      "/hostnet/enp2s0/statistics/rx_bytes": "4000",
      "/hostnet/enp2s0/statistics/tx_bytes": "8000",
      "/hostnet/enp2s0/speed": "2500",
    };
    const snapshot = await createHostSensors(deps(files, { hostNetwork: false })).snapshot();
    expect(snapshot.network.map((adapter) => adapter.name)).toEqual(["enp2s0"]);
    expect(snapshot.network[0]).toMatchObject({ rxBytes: 4000, txBytes: 8000, speedMbps: 2500 });
  });

  it("adds the NVIDIA GPUs to the GPUs of sysfs", async () => {
    const files = {
      ...hostFiles(""),
      "/sys/class/drm/card0/device/vendor": "0x8086",
      "/sys/class/drm/card0/gt_cur_freq_mhz": "350",
    };
    const runForOutput = vi.fn(async () => "NVIDIA T400, 5, 40, 100, 4096, 20, 1500, 5000");
    const snapshot = await createHostSensors(deps(files, { runForOutput })).snapshot();
    expect(snapshot.gpus.map((gpu) => gpu.maker)).toEqual(["nvidia", "intel"]);
  });

  it("copes with a host where nothing can be read", async () => {
    const snapshot = await createHostSensors(deps({}, { statfs: () => null })).snapshot();
    expect(snapshot.cpu.identity).toEqual({ name: "CPU", vendor: "other" });
    expect(snapshot).toMatchObject({
      memory: { ram: null, swap: null },
      hwmon: [],
      gpus: [],
      drives: [],
      network: [],
    });
    expect(snapshot.cpu.load).toBeNull();
  });
});
