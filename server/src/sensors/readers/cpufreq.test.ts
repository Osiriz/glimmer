import { describe, expect, it } from "vitest";
import { readCpuClocks } from "./cpufreq";
import { fakeSysfs } from "./fakeSysfs";

const CPU = "/sys/devices/system/cpu";

describe("readCpuClocks", () => {
  it("reads the clock of every CPU in MHz, ascending by index, past the other entries of the folder", () => {
    // the four cores of a small Intel CPU (made-up clocks); cpuidle, cpufreq, online and the like are no CPUs
    const sys = fakeSysfs({
      [`${CPU}/cpu10/cpufreq/scaling_cur_freq`]: "700000",
      [`${CPU}/cpu2/cpufreq/scaling_cur_freq`]: "2900000",
      [`${CPU}/cpu0/cpufreq/scaling_cur_freq`]: "3400123",
      [`${CPU}/cpu1/cpufreq/scaling_cur_freq`]: "800000",
      [`${CPU}/cpuidle/current_driver`]: "intel_idle",
      [`${CPU}/cpufreq/policy0/scaling_driver`]: "intel_pstate",
      [`${CPU}/online`]: "0-3",
    });
    expect(readCpuClocks(sys)).toEqual([
      { index: 0, mhz: 3400.123 },
      { index: 1, mhz: 800 },
      { index: 2, mhz: 2900 },
      { index: 10, mhz: 700 },
    ]);
  });

  it("leaves out CPUs without cpufreq, with an unreadable, zero or malformed clock", () => {
    const sys = fakeSysfs({
      [`${CPU}/cpu0/topology/core_id`]: "0",
      [`${CPU}/cpu1/cpufreq/scaling_cur_freq`]: null,
      [`${CPU}/cpu2/cpufreq/scaling_cur_freq`]: "0",
      [`${CPU}/cpu3/cpufreq/scaling_cur_freq`]: "-800000",
      [`${CPU}/cpu4/cpufreq/scaling_cur_freq`]: "800 MHz",
      [`${CPU}/cpu5/cpufreq/scaling_cur_freq`]: "1".repeat(11),
      [`${CPU}/cpu6/cpufreq/scaling_cur_freq`]: "800000",
    });
    expect(readCpuClocks(sys)).toEqual([{ index: 6, mhz: 800 }]);
  });

  it("takes only entries named cpu<number>", () => {
    const sys = fakeSysfs({
      [`${CPU}/cpu1/cpufreq/scaling_cur_freq`]: "800000",
      [`${CPU}/cpu1x/online`]: "1",
      [`${CPU}/mycpu1/online`]: "1",
    });
    expect(readCpuClocks(sys).map((clock) => clock.index)).toEqual([1]);
  });

  it("ignores indexes no kernel can have and gives nothing without the folder", () => {
    const sys = fakeSysfs({
      [`${CPU}/cpu8191/cpufreq/scaling_cur_freq`]: "800000",
      [`${CPU}/cpu8192/cpufreq/scaling_cur_freq`]: "800000",
    });
    expect(readCpuClocks(sys).map((clock) => clock.index)).toEqual([8191]);
    expect(readCpuClocks(fakeSysfs({}))).toEqual([]);
  });
});
