import { describe, expect, it } from "vitest";
import { fakeSysfs } from "./fakeSysfs";
import { createRaplReader, energyBetween } from "./rapl";

const CAP = "/sys/class/powercap";
const RANGE = "262143328850";

/**
 * A fake powercap folder with one package zone and its sub-zones, and a clock the test moves.
 * @param energy the package's energy counter by reading (one entry per call of the reader)
 * @returns the reader and its clock
 */
function packageReader(energy: readonly (string | null)[]): {
  read: () => ReturnType<ReturnType<typeof createRaplReader>>;
  clock: { ms: number };
} {
  const clock = { ms: 1000 };
  const files: Record<string, string | null> = {
    [`${CAP}/intel-rapl:0/name`]: "package-0",
    [`${CAP}/intel-rapl:0/energy_uj`]: null,
    [`${CAP}/intel-rapl:0/max_energy_range_uj`]: RANGE,
    [`${CAP}/intel-rapl:0:0/name`]: "core",
    [`${CAP}/intel-rapl:0:0/energy_uj`]: "1",
    [`${CAP}/intel-rapl/enabled`]: "1",
  };
  const reader = createRaplReader(fakeSysfs(files), () => clock.ms);
  let call = 0;
  return {
    read: () => {
      files[`${CAP}/intel-rapl:0/energy_uj`] = energy[call++] ?? null;
      return reader();
    },
    clock,
  };
}

describe("energyBetween", () => {
  it("is the difference, or the way over the wrap when the counter went back", () => {
    expect(energyBetween(100, 350, null)).toBe(250);
    expect(energyBetween(900, 100, 1000)).toBe(200);
  });

  it("is unknown when the counter went back without a range or past it", () => {
    expect(energyBetween(900, 100, null)).toBeNull();
    expect(energyBetween(900, 100, 800)).toBeNull();
  });

  it("counts a counter that went back to exactly the top of its range as one wrap", () => {
    expect(energyBetween(1000, 100, 1000)).toBe(100);
  });
});

describe("createRaplReader", () => {
  it("has no power on the first reading and the package power since the previous one afterwards", () => {
    const { read, clock } = packageReader(["1000000", "7000000", "7000000"]);
    expect(read()).toEqual([]);
    clock.ms += 1000;
    // 6 J in 1 s
    expect(read()).toEqual([{ index: 0, watts: 6 }]);
    clock.ms += 500;
    expect(read()).toEqual([{ index: 0, watts: 0 }]);
  });

  it("counts over the wrap of the energy counter", () => {
    const { read, clock } = packageReader([String(Number(RANGE) - 1_000_000), "2000000"]);
    read();
    clock.ms += 1000;
    expect(read()).toEqual([{ index: 0, watts: 3 }]);
  });

  it("gives nothing when the clock did not move, and measures from the latest reading then", () => {
    const { read, clock } = packageReader(["0", "5000000", "9000000"]);
    read();
    expect(read()).toEqual([]);
    clock.ms += 2000;
    expect(read()).toEqual([{ index: 0, watts: 2 }]);
  });

  it("gives nothing for Docker's masked files and for malformed counters", () => {
    const { read, clock } = packageReader([null, "12 uJ", "-5", "1".repeat(16)]);
    for (let n = 0; n < 4; n++) {
      expect(read()).toEqual([]);
      clock.ms += 1000;
    }
  });

  it("reads several packages, ascending, and skips zones that are no packages", () => {
    const files: Record<string, string> = {
      [`${CAP}/intel-rapl:1/name`]: "package-1",
      [`${CAP}/intel-rapl:1/energy_uj`]: "0",
      [`${CAP}/intel-rapl:0/name`]: "package-0",
      [`${CAP}/intel-rapl:0/energy_uj`]: "0",
      [`${CAP}/intel-rapl:2/name`]: "psys",
      [`${CAP}/intel-rapl:2/energy_uj`]: "0",
      [`${CAP}/intel-rapl:3/energy_uj`]: "0",
      [`${CAP}/dtpm/name`]: "package-9",
    };
    let ms = 0;
    const read = createRaplReader(fakeSysfs(files), () => ms);
    read();
    files[`${CAP}/intel-rapl:0/energy_uj`] = "10000000";
    files[`${CAP}/intel-rapl:1/energy_uj`] = "20000000";
    files[`${CAP}/intel-rapl:2/energy_uj`] = "30000000";
    files[`${CAP}/intel-rapl:3/energy_uj`] = "30000000";
    ms = 1000;
    expect(read()).toEqual([
      { index: 0, watts: 10 },
      { index: 1, watts: 20 },
    ]);
  });

  it("takes only whole zone and package names, and zones of any number", () => {
    const files: Record<string, string> = {
      [`${CAP}/intel-rapl:12/name`]: "package-12",
      [`${CAP}/intel-rapl:12/energy_uj`]: "0",
      [`${CAP}/intel-rapl:3/name`]: "package-3x",
      [`${CAP}/intel-rapl:3/energy_uj`]: "0",
      [`${CAP}/intel-rapl:4/name`]: "xpackage-4",
      [`${CAP}/intel-rapl:4/energy_uj`]: "0",
      [`${CAP}/xintel-rapl:5/name`]: "package-5",
      [`${CAP}/xintel-rapl:5/energy_uj`]: "0",
      [`${CAP}/intel-rapl:6x/name`]: "package-6",
      [`${CAP}/intel-rapl:6x/energy_uj`]: "0",
      [`${CAP}/intel-rapl:6/name`]: "package-10",
      [`${CAP}/intel-rapl:6/energy_uj`]: "0",
    };
    let ms = 0;
    const read = createRaplReader(fakeSysfs(files), () => ms);
    read();
    for (const zone of [3, 4, 5, 6, 12]) files[`${CAP}/intel-rapl:${zone}/energy_uj`] = "1000000";
    files[`${CAP}/xintel-rapl:5/energy_uj`] = "1000000";
    files[`${CAP}/intel-rapl:6x/energy_uj`] = "1000000";
    ms = 1000;
    expect(read().map((power) => power.index)).toEqual([6, 12]);
  });

  it("reads at most 16 packages, whatever else the folder lists first", () => {
    // the sub-zone of package 0 must not take a place of its own
    const files: Record<string, string> = {
      [`${CAP}/intel-rapl/enabled`]: "1",
      [`${CAP}/intel-rapl:0:0/name`]: "core",
      [`${CAP}/intel-rapl:0:0/energy_uj`]: "0",
      [`${CAP}/xintel-rapl:0/name`]: "package-0",
      [`${CAP}/xintel-rapl:0/energy_uj`]: "0",
    };
    for (let n = 0; n < 20; n++) {
      files[`${CAP}/intel-rapl:${n}/name`] = "package-0";
      files[`${CAP}/intel-rapl:${n}/energy_uj`] = "0";
    }
    let ms = 0;
    const read = createRaplReader(fakeSysfs(files), () => ms);
    read();
    for (let n = 0; n < 20; n++) files[`${CAP}/intel-rapl:${n}/energy_uj`] = "1000000";
    ms = 1000;
    expect(read()).toHaveLength(16);
  });

  it("gives nothing when the counter went back and its range is unknown", () => {
    const files: Record<string, string> = {
      [`${CAP}/intel-rapl:0/name`]: "package-0",
      [`${CAP}/intel-rapl:0/energy_uj`]: "9000000",
    };
    let ms = 0;
    const read = createRaplReader(fakeSysfs(files), () => ms);
    read();
    files[`${CAP}/intel-rapl:0/energy_uj`] = "1000000";
    ms = 1000;
    expect(read()).toEqual([]);
  });

  it("gives nothing without the powercap folder", () => {
    expect(createRaplReader(fakeSysfs({}), () => 0)()).toEqual([]);
  });
});
