import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseCpuInfo, readCpuTopology } from "./cpuInfo";
import { fakeSysfs } from "./fakeSysfs";

const CPU = "/sys/devices/system/cpu";

describe("parseCpuInfo", () => {
  it("reads the model name and the maker of an Intel CPU, collapsing blanks and taking the first block", () => {
    const text = [
      "processor\t: 0",
      "vendor_id\t: GenuineIntel",
      "model name\t: Intel(R)   Example",
      "",
      "processor\t: 1",
      "vendor_id\t: GenuineIntel",
      "model name\t: Something else",
    ].join("\n");
    expect(parseCpuInfo(text)).toEqual({ name: "Intel(R) Example", vendor: "intel" });
  });

  it("knows AMD and calls every other maker 'other'", () => {
    expect(
      parseCpuInfo("vendor_id: AuthenticAMD\nmodel name: AMD Ryzen 5 5600X 6-Core Processor").vendor,
    ).toBe("amd");
    expect(parseCpuInfo("vendor_id: HygonGenuine\nmodel name: X").vendor).toBe("other");
  });

  it("gives a generic name without a model name (ARM boards) and for an unreadable file", () => {
    expect(parseCpuInfo("Hardware\t: BCM2711\nprocessor : 0")).toEqual({ name: "CPU", vendor: "other" });
    expect(parseCpuInfo(null)).toEqual({ name: "CPU", vendor: "other" });
    expect(parseCpuInfo("model name:   \n")).toEqual({ name: "CPU", vendor: "other" });
  });

  it("drops characters that are not printable ASCII, shortens long names and reads Windows line ends", () => {
    expect(parseCpuInfo("model name: Ryzen\u00ae 5\u0000\r\n").name).toBe("Ryzen 5");
    expect(parseCpuInfo(`model name: ${"x".repeat(100)}`).name).toHaveLength(64);
  });

  it("skips lines without a colon", () => {
    expect(parseCpuInfo("no colon here\nmodel names\nmodel name: ok").name).toBe("ok");
  });
});

describe("readCpuTopology", () => {
  it("gives every logical CPU its package and core, so threads of one core share a key", () => {
    const sys = fakeSysfs({
      [`${CPU}/cpu0/topology/physical_package_id`]: "0",
      [`${CPU}/cpu0/topology/core_id`]: "0",
      [`${CPU}/cpu1/topology/physical_package_id`]: "0",
      [`${CPU}/cpu1/topology/core_id`]: "1",
      [`${CPU}/cpu2/topology/physical_package_id`]: "0",
      [`${CPU}/cpu2/topology/core_id`]: "0",
      [`${CPU}/cpuidle/current_driver`]: "intel_idle",
    });
    const cores = readCpuTopology(sys);
    expect([...cores.keys()]).toEqual([0, 1, 2]);
    expect(cores.get(0)).toBe(cores.get(2));
    expect(cores.get(0)).not.toBe(cores.get(1));
  });

  it("gives a CPU without readable topology a core of its own", () => {
    const sys = fakeSysfs({
      [`${CPU}/cpu0/topology/physical_package_id`]: "0",
      [`${CPU}/cpu0/topology/core_id`]: "0",
      [`${CPU}/cpu1/topology/physical_package_id`]: null,
      [`${CPU}/cpu1/topology/core_id`]: "0",
      [`${CPU}/cpu2/topology/physical_package_id`]: "-1",
      [`${CPU}/cpu2/topology/core_id`]: "0",
      [`${CPU}/cpu3/online`]: "1",
    });
    const cores = readCpuTopology(sys);
    expect(new Set(cores.values()).size).toBe(4);
  });

  it("gives a CPU a core of its own when only one of package and core is usable, even if two CPUs look alike", () => {
    const broken: [string | null, string | null][] = [
      [null, "0"],
      ["0", null],
      ["-1", "0"],
      ["0", "-1"],
      ["0", "1x"],
      ["x1", "0"],
      ["1234567", "0"],
      ["0", "1234567"],
    ];
    const files: Record<string, string | null> = {};
    broken.forEach(([pkg, core], position) => {
      for (const cpu of [position * 2, position * 2 + 1]) {
        files[`${CPU}/cpu${cpu}/topology/physical_package_id`] = pkg;
        files[`${CPU}/cpu${cpu}/topology/core_id`] = core;
      }
    });
    expect(new Set(readCpuTopology(fakeSysfs(files)).values()).size).toBe(broken.length * 2);
  });

  it("joins threads of a core whose ids have up to six digits", () => {
    const sys = fakeSysfs({
      [`${CPU}/cpu0/topology/physical_package_id`]: "0",
      [`${CPU}/cpu0/topology/core_id`]: "123456",
      [`${CPU}/cpu1/topology/physical_package_id`]: "0",
      [`${CPU}/cpu1/topology/core_id`]: "123456",
    });
    const cores = readCpuTopology(sys);
    expect(cores.get(0)).toBe(cores.get(1));
    expect(cores.get(0)).not.toMatch(/^thread/);
  });

  it("lists the CPUs ascending by index and takes only entries named cpu<number>", () => {
    const sys = fakeSysfs({
      [`${CPU}/cpu10/online`]: "1",
      [`${CPU}/cpu2/online`]: "1",
      [`${CPU}/cpu1/online`]: "1",
      [`${CPU}/cpu3x/online`]: "1",
      [`${CPU}/mycpu4/online`]: "1",
    });
    expect([...readCpuTopology(sys).keys()]).toEqual([1, 2, 10]);
  });

  it("ignores indexes no kernel can have and gives nothing without the folder", () => {
    const sys = fakeSysfs({ [`${CPU}/cpu8192/online`]: "1", [`${CPU}/cpu8191/online`]: "1" });
    expect([...readCpuTopology(sys).keys()]).toEqual([8191]);
    expect(readCpuTopology(fakeSysfs({})).size).toBe(0);
  });
});

describe("a real kernel (Linux 6.18 in WSL2, names and sizes replaced)", () => {
  it("reads the name and the maker from the first processor block", () => {
    const text = readFileSync(new URL("./fixtures/real-proc-cpuinfo.txt", import.meta.url), "utf8");
    expect(parseCpuInfo(text)).toEqual({ name: "AMD Example 8-Core Processor", vendor: "amd" });
  });
});
