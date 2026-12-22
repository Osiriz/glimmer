import { describe, expect, it } from "vitest";
import { fakeSysfs } from "./fakeSysfs";
import { readHwmon } from "./hwmon";

const HW = "/sys/class/hwmon";
const NVME_DEVICE = "/sys/devices/pci0000:00/0000:00:1d.0/0000:01:00.0/nvme/nvme0";

/**
 * The chips of a small Intel host (coretemp, nvme, acpitz, it8613), with made-up values. The
 * Super-I/O chip has fans and voltages; its temperature here is an assumption.
 * @returns the fake sysfs
 */
function intelHost(): ReturnType<typeof fakeSysfs> {
  return fakeSysfs(
    {
      [`${HW}/hwmon0/name`]: "acpitz",
      [`${HW}/hwmon0/temp1_input`]: "27800",
      [`${HW}/hwmon1/name`]: "nvme",
      [`${HW}/hwmon1/temp1_input`]: "38850",
      [`${HW}/hwmon1/temp1_label`]: "Composite",
      [`${HW}/hwmon1/temp1_max`]: "81850",
      [`${HW}/hwmon1/temp2_input`]: "38850",
      [`${HW}/hwmon1/temp2_label`]: "Sensor 1",
      [`${HW}/hwmon1/temp3_input`]: "41850",
      [`${HW}/hwmon1/temp3_label`]: "Sensor 2",
      [`${HW}/hwmon2/name`]: "coretemp",
      [`${HW}/hwmon2/temp1_input`]: "45000",
      [`${HW}/hwmon2/temp1_label`]: "Package id 0",
      [`${HW}/hwmon2/temp1_crit`]: "105000",
      [`${HW}/hwmon2/temp2_input`]: "43000",
      [`${HW}/hwmon2/temp2_label`]: "Core 0",
      [`${HW}/hwmon2/temp3_input`]: "44000",
      [`${HW}/hwmon2/temp3_label`]: "Core 1",
      [`${HW}/hwmon2/temp4_input`]: "42000",
      [`${HW}/hwmon2/temp4_label`]: "Core 2",
      [`${HW}/hwmon2/temp5_input`]: "45000",
      [`${HW}/hwmon2/temp5_label`]: "Core 3",
      [`${HW}/hwmon3/name`]: "it8613",
      [`${HW}/hwmon3/fan1_input`]: "1200",
      [`${HW}/hwmon3/in0_input`]: "1056",
      [`${HW}/hwmon3/temp1_input`]: "36000",
    },
    { [`${HW}/hwmon1/device`]: NVME_DEVICE },
  );
}

describe("readHwmon", () => {
  it("reads every chip with its driver name, device and temperatures in °C", () => {
    const chips = readHwmon(intelHost());
    expect(chips.map((chip) => chip.name)).toEqual(["acpitz", "nvme", "coretemp", "it8613"]);
    expect(chips[0]).toEqual({
      id: "hwmon0",
      name: "acpitz",
      device: null,
      temperatures: [{ index: 1, label: null, celsius: 27.8 }],
    });
    expect(chips[1]?.device).toBe(NVME_DEVICE);
    expect(chips[1]?.temperatures.map((temp) => temp.label)).toEqual(["Composite", "Sensor 1", "Sensor 2"]);
    expect(chips[2]?.temperatures).toEqual([
      { index: 1, label: "Package id 0", celsius: 45 },
      { index: 2, label: "Core 0", celsius: 43 },
      { index: 3, label: "Core 1", celsius: 44 },
      { index: 4, label: "Core 2", celsius: 42 },
      { index: 5, label: "Core 3", celsius: 45 },
    ]);
  });

  it("orders chips and temperatures by number, not by text", () => {
    const chips = readHwmon(
      fakeSysfs({
        [`${HW}/hwmon10/temp10_input`]: "1000",
        [`${HW}/hwmon10/temp2_input`]: "2000",
        [`${HW}/hwmon9/temp1_input`]: "3000",
      }),
    );
    expect(chips.map((chip) => chip.id)).toEqual(["hwmon9", "hwmon10"]);
    expect(chips[1]?.temperatures.map((temp) => temp.index)).toEqual([2, 10]);
  });

  it("reads the device folder of an old driver, but only when the chip folder has no temperature", () => {
    const chips = readHwmon(
      fakeSysfs({
        [`${HW}/hwmon0/device/temp1_input`]: "50000",
        [`${HW}/hwmon1/temp1_input`]: "30000",
        [`${HW}/hwmon1/device/temp1_input`]: "99000",
      }),
    );
    expect(chips.map((chip) => chip.temperatures[0]?.celsius)).toEqual([50, 30]);
  });

  it("keeps temperatures below zero and drops unreadable or malformed ones, and chips left without any", () => {
    const chips = readHwmon(
      fakeSysfs({
        [`${HW}/hwmon0/temp1_input`]: "-5500",
        [`${HW}/hwmon0/temp2_input`]: null,
        [`${HW}/hwmon0/temp3_input`]: "45.5",
        [`${HW}/hwmon0/temp4_input`]: "1".repeat(10),
        [`${HW}/hwmon1/name`]: "fans-only",
        [`${HW}/hwmon1/fan1_input`]: "900",
        [`${HW}/hwmon2/temp1_input`]: "hot",
      }),
    );
    expect(chips).toEqual([
      { id: "hwmon0", name: null, device: null, temperatures: [{ index: 1, label: null, celsius: -5.5 }] },
    ]);
  });

  it("drops names and labels that are too long or not plain text", () => {
    const chips = readHwmon(
      fakeSysfs({
        [`${HW}/hwmon0/name`]: "x".repeat(65),
        [`${HW}/hwmon0/temp1_input`]: "1000",
        [`${HW}/hwmon0/temp1_label`]: "Core\u00a00",
        [`${HW}/hwmon0/temp2_input`]: "1000",
        [`${HW}/hwmon0/temp2_label`]: "x".repeat(64),
      }),
    );
    expect(chips[0]?.name).toBeNull();
    expect(chips[0]?.temperatures.map((temp) => temp.label)).toEqual([null, "x".repeat(64)]);
  });

  it("bounds the chips and the temperatures of a chip", () => {
    const files: Record<string, string> = {};
    for (let n = 0; n < 70; n++) files[`${HW}/hwmon${n}/temp1_input`] = "1000";
    for (let n = 1; n <= 300; n++) files[`${HW}/hwmon0/temp${n}_input`] = "1000";
    const chips = readHwmon(fakeSysfs(files));
    expect(chips).toHaveLength(64);
    expect(chips[0]?.temperatures).toHaveLength(256);
  });

  it("takes only whole names as chips and as temperature files, not names that merely contain one", () => {
    const chips = readHwmon(
      fakeSysfs({
        [`${HW}/xhwmon3/temp1_input`]: "9000",
        [`${HW}/hwmon3x/temp1_input`]: "9000",
        [`${HW}/hwmon3/xtemp1_input`]: "9000",
        [`${HW}/hwmon3/temp1_inputx`]: "9000",
        [`${HW}/hwmon3/temp1_input`]: "30000",
      }),
    );
    expect(chips).toHaveLength(1);
    expect(chips[0]?.temperatures).toEqual([{ index: 1, label: null, celsius: 30 }]);
  });

  it("does not let entries that are no chip or no temperature file take one of the bounded places", () => {
    const files: Record<string, string> = { [`${HW}/power/temp1_input`]: "1000" };
    for (let n = 0; n < 64; n++) files[`${HW}/hwmon${n}/temp1_input`] = "1000";
    files[`${HW}/hwmon0/temp1_max`] = "1000";
    files[`${HW}/hwmon1/name`] = "chip";
    for (let n = 2; n <= 257; n++) files[`${HW}/hwmon1/temp${n}_input`] = "1000";
    const chips = readHwmon(fakeSysfs(files));
    expect(chips).toHaveLength(64);
    expect(chips[1]?.temperatures).toHaveLength(256);
  });

  it("gives nothing without the folder and skips entries that are no chips", () => {
    expect(readHwmon(fakeSysfs({}))).toEqual([]);
    expect(readHwmon(fakeSysfs({ [`${HW}/power/temp1_input`]: "1000" }))).toEqual([]);
  });
});
