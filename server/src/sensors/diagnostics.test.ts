import { describe, expect, it, vi } from "vitest";
import { collectDiagnostics } from "./diagnostics";
import type { DiagnosticsDeps } from "./diagnostics";
import type { HostSensors } from "./hostSensors";
import { fakeSysfs } from "./readers/fakeSysfs";
import type { HostSnapshot } from "./lhmTree";

const HW = "/sys/class/hwmon";
const DRM = "/sys/class/drm";
const CPU = "/sys/devices/system/cpu";

/** A host with secrets in it: a host name, drive names and mount sources that must not leave the box. */
const FILES: Record<string, string | null> = {
  "/proc/sys/kernel/osrelease": "6.12.0-test",
  "/proc/stat": "cpu  1 2 3 4\ncpu0 1 2 3 4\nintr 1 2 3\nbtime 1766100000",
  "/proc/meminfo": "MemTotal: 1024 kB\nMemAvailable: 512 kB",
  "/proc/cpuinfo":
    "processor: 0\nvendor_id: GenuineIntel\nmodel name: Intel(R) Example\nflags: fpu vme\nserial: SECRET123\n",
  "/proc/net/dev": "enp1s0: 1 0 0 0 0 0 0 0 2 0",
  "/proc/self/mountinfo": [
    "1 0 259:2 / /hostfs/PrivateFamilyPhotos rw - ext4 /dev/nvme0n1p2 rw",
    "2 0 0:55 / /hostfs/Backup rw - nfs4 secret-nas.lan:/volume1/me rw",
    "3 0 0:98 / / rw - overlay overlay rw",
    "4 0 0:99 / /hostfs/gone rw",
  ].join("\n"),
  "/hostfs/PrivateFamilyPhotos/.keep": "",
  "/hostfs/Backup/.keep": "",
  [`${CPU}/cpu0/cpufreq/scaling_cur_freq`]: "800000",
  [`${CPU}/cpu0/topology/core_id`]: "0",
  [`${CPU}/cpu0/topology/physical_package_id`]: "0",
  [`${HW}/hwmon0/name`]: "coretemp",
  [`${HW}/hwmon0/temp1_input`]: "45000",
  [`${HW}/hwmon0/temp1_label`]: "Package id 0",
  [`${HW}/hwmon0/temp1_crit`]: "105000",
  [`${HW}/hwmon1/name`]: "nvme",
  [`${HW}/hwmon1/device/temp1_input`]: "40000",
  [`${HW}/hwmon1/device/serial`]: "SERIAL-1234",
  [`${DRM}/card0/device/vendor`]: "0x1002",
  [`${DRM}/card0/device/gpu_busy_percent`]: "5",
  [`${DRM}/card0/device/device`]: "0x73bf",
  [`${DRM}/card0/device/mem_info_vram_used`]: "1048576",
  [`${DRM}/card0/device/mem_info_vram_total`]: "8589934592",
  [`${DRM}/card0/device/hwmon/hwmon3/temp1_input`]: "50000",
  [`${DRM}/card0/device/hwmon/hwmon3/temp1_label`]: "edge",
  [`${DRM}/card1/device/vendor`]: "0x8086",
  [`${DRM}/card1/gt_cur_freq_mhz`]: "350",
  [`${DRM}/card1/device/tile0/gt0/freq0/act_freq`]: "1200",
  "/sys/class/powercap/intel-rapl:0/name": "package-0",
  "/sys/class/powercap/intel-rapl:0/energy_uj": null,
  "/sys/class/powercap/intel-rapl:0:0/name": "core",
  "/sys/class/net/enp1s0/device/vendor": "0x8086",
  "/sys/class/net/enp1s0/address": "aa:bb:cc:dd:ee:ff",
  "/sys/class/net/enp1s0/speed": "1000",
  "/sys/class/net/lo/mtu": "65536",
  "/hostnet/enp1s0/statistics/rx_bytes": "1234",
  "/hostnet/enp1s0/statistics/tx_bytes": "5678",
  "/hostnet/enp1s0/speed": "1000",
  "/hostnet/enp1s0/address": "aa:bb:cc:dd:ee:ff",
  "/hostnet/plain/.keep": "",
  "/hostnet/a name that is far too long/statistics/rx_bytes": "1",
};

/** Where the device link of a chip leads (a PCI path, no secret). */
const LINKS: Record<string, string> = {
  [`${HW}/hwmon0/device`]: "/sys/devices/pci0000:00/0000:00:1f.0",
};

const SNAPSHOT: HostSnapshot = {
  hostname: "my-secret-hostname",
  cpu: {
    identity: { name: "Intel(R) Example", vendor: "intel" },
    load: null,
    clocks: [],
    topology: new Map(),
    power: [],
  },
  memory: { ram: { usedGb: 1, availableGb: 1, percent: 50 }, swap: null },
  hwmon: [],
  gpus: [],
  drives: [
    { name: "PrivateFamilyPhotos", totalGb: 100, freeGb: 50, usedPercent: 50, device: null },
    { name: "Backup", totalGb: 10, freeGb: 5, usedPercent: 50, device: null },
    { name: "unknown", totalGb: 10, freeGb: 5, usedPercent: 50, device: null },
  ],
  network: [],
};

/**
 * The diagnostics over the fixture.
 * @param changes what differs
 * @returns the report
 */
async function collect(changes: Partial<DiagnosticsDeps> = {}) {
  const sensors: HostSensors = { snapshot: async () => SNAPSHOT };
  // The report is sent as JSON, so the test reads it as JSON.
  const report = await collectDiagnostics({
    sys: fakeSysfs(FILES, LINKS) as DiagnosticsDeps["sys"],
    statfs: () => ({ bsize: 4096, blocks: 100, bavail: 50 }),
    runForOutput: async () => "NVIDIA T400, 5, 40, 100, 4096, 20, 1500, 5000",
    sensors,
    hostNetwork: false,
    version: "9.9.9",
    ...changes,
  });
  return JSON.parse(JSON.stringify(report));
}

describe("collectDiagnostics", () => {
  it("collects the excerpts the readers use: kernel, /proc, CPUs, chips, cards, zones, adapters", async () => {
    const report = await collect();
    expect(report).toMatchObject({ version: "9.9.9", hostNetwork: false, kernel: "6.12.0-test" });
    expect(report.proc.stat).toEqual(["cpu  1 2 3 4", "cpu0 1 2 3 4"]);
    expect(report.proc.meminfo).toContain("MemTotal");
    expect(report.proc.netDev).toContain("enp1s0");
    expect(report.sys.cpu.cpu0).toEqual({
      scaling_cur_freq: "800000",
      physical_package_id: "0",
      core_id: "0",
    });
    expect(report.sys.hwmon.hwmon0).toMatchObject({
      name: "coretemp",
      files: { temp1_input: "45000", temp1_label: "Package id 0" },
    });
    expect(report.sys.hwmon.hwmon1.deviceFiles).toEqual({ temp1_input: "40000" });
    expect(report.sys.drm.card0.files).toEqual({
      vendor: "0x1002",
      device: "0x73bf",
      gpu_busy_percent: "5",
      mem_info_vram_used: "1048576",
      mem_info_vram_total: "8589934592",
    });
    expect(report.sys.hwmon.hwmon0.device).toBe("/sys/devices/pci0000:00/0000:00:1f.0");
    expect(report.sys.drm.card0.hwmon).toEqual({ temp1_input: "50000", temp1_label: "edge" });
    expect(report.sys.drm.card1).toMatchObject({ gtCurFreqMhz: "350", xeActFreq: "1200", hwmon: null });
    expect(report.sys.powercap["intel-rapl:0"]).toEqual({
      name: "package-0",
      energy_uj: null,
      max_energy_range_uj: null,
    });
    // the sub-zones (core, uncore, dram) are listed too: they show what a host offers
    expect(Object.keys(report.sys.powercap)).toEqual(["intel-rapl:0", "intel-rapl:0:0"]);
    expect(report.sys.net).toEqual({
      enp1s0: { physical: true, speed: "1000" },
      lo: { physical: false, speed: null },
    });
    expect(report.nvidiaSmi).toContain("T400");
    expect((report.tree as { Text: string }).Text).toBe("Sensor");
  });

  it("lists the adapters mounted under /hostnet with the files the reader uses, and not their addresses", async () => {
    const report = await collect();
    expect(report.hostnet).toEqual({
      enp1s0: { rx_bytes: "1234", tx_bytes: "5678", speed: "1000" },
      plain: { rx_bytes: null, tx_bytes: null, speed: null },
    });
    expect((await collect({ sys: fakeSysfs({}) as DiagnosticsDeps["sys"] })).hostnet).toEqual({});
  });

  it("keeps only identifying-free keys of /proc/cpuinfo and no thresholds of the chips", async () => {
    const report = await collect();
    expect(report.proc.cpuinfo).toEqual({ vendor_id: "GenuineIntel", "model name": "Intel(R) Example" });
    expect(report.sys.hwmon.hwmon0.files).not.toHaveProperty("temp1_crit");
  });

  it("replaces the host name, the drive names and the mount sources", async () => {
    const report = await collect();
    const text = JSON.stringify(report);
    for (const secret of [
      "my-secret-hostname",
      "PrivateFamilyPhotos",
      "secret-nas",
      "SERIAL-1234",
      "SECRET123",
      "aa:bb",
    ]) {
      expect(text).not.toContain(secret);
    }
    expect(report.hostfs.map((entry: { name: string }) => entry.name)).toEqual(["drive1", "drive2"]);
    expect(report.proc.hostfsMounts).toEqual(["drive2 259:2 ext4", "drive1 0:55 nfs4"]);
    expect(JSON.stringify(report.tree)).toContain("drive1");
    expect(JSON.stringify(report.tree)).toContain('"Text":"other"');
  });

  it("says that nvidia-smi is not available, with the error code, instead of failing", async () => {
    const withCode = await collect({
      runForOutput: () => Promise.reject(Object.assign(new Error("x"), { code: "ENOENT" })),
    });
    expect(withCode.nvidiaSmi).toBe("not available (ENOENT)");
    const withoutCode = await collect({ runForOutput: () => Promise.reject(new Error("x")) });
    expect(withoutCode.nvidiaSmi).toBe("not available (error)");
  });

  it("shortens very long outputs and works on a host without /proc and sysfs", async () => {
    const long = await collect({ runForOutput: async () => "x".repeat(100_000) });
    expect(long.nvidiaSmi).toHaveLength(64 * 1024);
    const empty = await collect({ sys: fakeSysfs({}) as DiagnosticsDeps["sys"] });
    expect(empty).toMatchObject({
      kernel: null,
      proc: { meminfo: null, stat: [], hostfsMounts: [] },
      hostfs: [],
    });
  });

  it("passes the right command to nvidia-smi and the right folder to statfs", async () => {
    const runForOutput = vi.fn(async () => "NVIDIA T400");
    const statfs = vi.fn((_path: string) => ({ bsize: 4096, blocks: 100, bavail: 50 }));
    await collect({ runForOutput, statfs });
    expect(runForOutput).toHaveBeenCalledWith(
      "nvidia-smi",
      expect.arrayContaining(["--format=csv,noheader,nounits"]),
    );
    expect(statfs.mock.calls.map(([path]) => path)).toEqual([
      "/hostfs/Backup",
      "/hostfs/PrivateFamilyPhotos",
    ]);
  });

  it("names the computer node 'host' instead of the host name", async () => {
    const report = await collect();
    expect(JSON.stringify(report.tree)).toContain('"Text":"host"');
  });

  it("bounds long texts to 64 KiB", async () => {
    const long = "x".repeat(100_000);
    const report = await collect({
      sys: fakeSysfs({
        "/proc/meminfo": long,
        "/proc/net/dev": long,
        "/proc/sys/kernel/osrelease": long,
        [`${HW}/hwmon0/name`]: long,
      }) as DiagnosticsDeps["sys"],
    });
    expect(report.proc.meminfo).toHaveLength(64 * 1024);
    expect(report.proc.netDev).toHaveLength(64 * 1024);
    expect(report.kernel).toHaveLength(64 * 1024);
    expect(report.sys.hwmon.hwmon0.name).toHaveLength(64 * 1024);
  });

  it("lists at most 256 entries per folder, the lowest numbers first, in numeric order", async () => {
    const files: Record<string, string | null> = {};
    // inserted descending, so that only sorting (numerically: cpu2 before cpu10) gives the order below
    for (let index = 299; index >= 0; index--) {
      files[`${CPU}/cpu${index}/topology/core_id`] = "0";
      files[`${DRM}/card${index}/device/vendor`] = "0x1";
      files[`/hostfs/mount${String(index).padStart(3, "0")}/.keep`] = "";
    }
    const statfs = vi.fn(() => null);
    const report = await collect({ sys: fakeSysfs(files) as DiagnosticsDeps["sys"], statfs });
    const expected = Array.from({ length: 256 }, (_, index) => `cpu${index}`);
    expect(Object.keys(report.sys.cpu)).toEqual(expected);
    expect(Object.keys(report.sys.drm)).toEqual(expected.map((name) => name.replace("cpu", "card")));
    expect(report.hostfs).toHaveLength(256);
    expect(statfs).toHaveBeenCalledTimes(256);
    expect(statfs).toHaveBeenLastCalledWith("/hostfs/mount255");
  });

  it("lists at most 256 CPU lines of /proc/stat", async () => {
    const lines = Array.from({ length: 300 }, (_, index) => `cpu${index} 1 2 3 4`).join("\n");
    const report = await collect({ sys: fakeSysfs({ "/proc/stat": lines }) as DiagnosticsDeps["sys"] });
    expect(report.proc.stat).toHaveLength(256);
  });

  it("reads the cpuinfo keys of a real kernel (tab before the colon) and only the first value of a key", async () => {
    const report = await collect({
      sys: fakeSysfs({
        "/proc/cpuinfo": [
          "models",
          "processor\t: 0",
          "vendor_id\t: AuthenticAMD",
          "cpu family\t: 25",
          "model\t\t: 97",
          "model name\t: AMD Ryzen 7",
          "stepping\t: 2",
          "Hardware\t: BCM2711",
          "CPU part\t: 0xd08",
          "model name\t: Second block",
          `flags\t\t: ${"x".repeat(10)}`,
        ].join("\n"),
      }) as DiagnosticsDeps["sys"],
    });
    expect(report.proc.cpuinfo).toEqual({
      vendor_id: "AuthenticAMD",
      "cpu family": "25",
      model: "97",
      "model name": "AMD Ryzen 7",
      stepping: "2",
      Hardware: "BCM2711",
      "CPU part": "0xd08",
    });
  });

  it("reads mount lines with blanks around them and drops lines that are no mounts", async () => {
    const report = await collect({
      sys: fakeSysfs({
        "/hostfs/Disk/.keep": "",
        "/proc/self/mountinfo": [
          "  7 0 8:1 / /hostfs/Disk rw - ext4 /dev/sda1 rw  ",
          "8 0 8:2 / /hostfs/Disk rw",
          "9 0 8:3 / /elsewhere rw - ext4 /dev/sda3 rw",
          "",
        ].join("\n"),
      }) as DiagnosticsDeps["sys"],
    });
    expect(report.proc.hostfsMounts).toEqual(["drive1 8:1 ext4"]);
  });

  it("shortens the cpuinfo values to 128 characters", async () => {
    const report = await collect({
      sys: fakeSysfs({ "/proc/cpuinfo": `model name\t: ${"x".repeat(200)}` }) as DiagnosticsDeps["sys"],
    });
    expect(report.proc.cpuinfo["model name"]).toHaveLength(128);
  });

  it("takes only entries with the exact names of the kernel's folders and files", async () => {
    const report = await collect({
      sys: fakeSysfs({
        // chips: hwmon10 has two digits; the others have extra characters before or after
        [`${HW}/hwmon10/temp10_input`]: "1000",
        [`${HW}/hwmon10/temp1_input`]: "2000",
        [`${HW}/hwmon10/xtemp2_input`]: "3",
        [`${HW}/hwmon10/temp3_input_x`]: "4",
        [`${HW}/hwmon10/temp1000_input`]: "5",
        [`${HW}/hwmon10/temp4_max`]: "6",
        [`${HW}/hwmon2x/name`]: "x",
        [`${HW}/xhwmon3/name`]: "x",
        // cards, with the folder of the first valid chip
        [`${DRM}/card10/device/vendor`]: "0x1",
        [`${DRM}/card10/device/hwmon/ahwmon1/temp1_input`]: "9",
        [`${DRM}/card10/device/hwmon/hwmon1x/temp1_input`]: "9",
        [`${DRM}/card10/device/hwmon/hwmon10/temp1_input`]: "42",
        [`${DRM}/card1x/device/vendor`]: "0x1",
        [`${DRM}/xcard2/device/vendor`]: "0x1",
        [`${CPU}/cpu12/cpufreq/scaling_cur_freq`]: "1",
        [`${CPU}/cpu3x/cpufreq/scaling_cur_freq`]: "1",
        [`${CPU}/xcpu4/cpufreq/scaling_cur_freq`]: "1",
        "/sys/class/powercap/intel-rapl:10/name": "package-10",
        "/sys/class/powercap/intel-rapl:1:12/name": "core",
        "/sys/class/powercap/intel-rapl:2x/name": "x",
        "/sys/class/powercap/intel-rapl:3:4:5/name": "x",
        "/sys/class/powercap/xintel-rapl:6/name": "x",
        "/sys/class/net/eth0/speed": "1000",
        "/sys/class/net/a_very_long_adapter_name/speed": "1000",
        "/sys/class/net/with space/speed": "1000",
      }) as DiagnosticsDeps["sys"],
    });
    expect(Object.keys(report.sys.hwmon)).toEqual(["hwmon10"]);
    expect(Object.keys(report.sys.hwmon.hwmon10.files)).toEqual(["temp1_input", "temp10_input"]);
    expect(Object.keys(report.sys.drm)).toEqual(["card10"]);
    expect(report.sys.drm.card10.hwmon).toEqual({ temp1_input: "42" });
    expect(Object.keys(report.sys.cpu)).toEqual(["cpu12"]);
    expect(Object.keys(report.sys.powercap)).toEqual(["intel-rapl:1:12", "intel-rapl:10"]);
    expect(Object.keys(report.sys.net)).toEqual(["eth0"]);
  });
});
