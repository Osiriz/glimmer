import { describe, expect, it } from "vitest";
import { readDrmGpus } from "./drmGpus";
import { fakeSysfs } from "./fakeSysfs";

const DRM = "/sys/class/drm";

/**
 * A host with an Intel iGPU (card0) and an AMD card (card1), with made-up values in the documented units.
 * @returns the fake sysfs
 */
function mixedHost() {
  return fakeSysfs({
    [`${DRM}/card0/device/vendor`]: "0x8086",
    [`${DRM}/card0/gt_cur_freq_mhz`]: "350",
    [`${DRM}/card0-HDMI-A-1/status`]: "disconnected",
    [`${DRM}/renderD128/device/vendor`]: "0x8086",
    [`${DRM}/card1/device/vendor`]: "0x1002",
    [`${DRM}/card1/device/gpu_busy_percent`]: "42",
    [`${DRM}/card1/device/mem_info_vram_used`]: String(2048 * 1024 * 1024),
    [`${DRM}/card1/device/mem_info_vram_total`]: String(8192 * 1024 * 1024),
    [`${DRM}/card1/device/hwmon/hwmon5/temp1_input`]: "55000",
    [`${DRM}/card1/device/hwmon/hwmon5/temp1_label`]: "edge",
    [`${DRM}/card1/device/hwmon/hwmon5/temp2_input`]: "66000",
    [`${DRM}/card1/device/hwmon/hwmon5/temp2_label`]: "junction",
    [`${DRM}/card1/device/hwmon/hwmon5/temp3_input`]: "70000",
    [`${DRM}/card1/device/hwmon/hwmon5/temp3_label`]: "mem",
    [`${DRM}/card1/device/hwmon/hwmon5/power1_average`]: "123000000",
    [`${DRM}/card1/device/hwmon/hwmon5/freq1_input`]: "1800000000",
    [`${DRM}/card1/device/hwmon/hwmon5/freq2_input`]: "1000000000",
  });
}

describe("readDrmGpus", () => {
  it("reads an AMD card: load, memory in MB, the temperatures by label, power in W and the clocks in MHz", () => {
    const amd = readDrmGpus(mixedHost()).find((gpu) => gpu.maker === "amd");
    expect(amd).toEqual({
      maker: "amd",
      index: 0,
      name: "AMD Radeon GPU",
      loadPercent: 42,
      tempC: 55,
      hotSpotC: 66,
      memTempC: 70,
      memUsedMb: 2048,
      memTotalMb: 8192,
      powerW: 123,
      clockMhz: 1800,
      memClockMhz: 1000,
    });
  });

  it("reads of an Intel card only the clock, and skips connectors and render nodes", () => {
    const gpus = readDrmGpus(mixedHost());
    expect(gpus.map((gpu) => gpu.maker)).toEqual(["intel", "amd"]);
    expect(gpus[0]).toMatchObject({
      maker: "intel",
      index: 0,
      clockMhz: 350,
      loadPercent: null,
      memTotalMb: null,
    });
    expect(gpus[0]?.name).not.toBe("");
  });

  it("reads the clock of an xe card and the instant power of an AMD card without an average", () => {
    const gpus = readDrmGpus(
      fakeSysfs({
        [`${DRM}/card0/device/vendor`]: "0x8086",
        [`${DRM}/card0/device/tile0/gt0/freq0/act_freq`]: "1200",
        [`${DRM}/card1/device/vendor`]: "0x1002",
        [`${DRM}/card1/device/hwmon/hwmon2/power1_input`]: "50000000",
      }),
    );
    expect(gpus[0]?.clockMhz).toBe(1200);
    expect(gpus[1]).toMatchObject({ powerW: 50, tempC: null, clockMhz: null, loadPercent: null });
  });

  it("numbers the cards of each maker on their own, ascending by card number", () => {
    const files: Record<string, string> = {};
    for (const [card, vendor] of [
      [10, "0x1002"],
      [2, "0x1002"],
      [3, "0x8086"],
      [4, "0x8086"],
    ] as const) {
      files[`${DRM}/card${card}/device/vendor`] = vendor;
    }
    expect(readDrmGpus(fakeSysfs(files)).map((gpu) => `${gpu.maker}${gpu.index}`)).toEqual([
      "amd0",
      "intel0",
      "intel1",
      "amd1",
    ]);
  });

  it("leaves NVIDIA cards to nvidia-smi and ignores unknown vendors and missing files", () => {
    const gpus = readDrmGpus(
      fakeSysfs({
        [`${DRM}/card0/device/vendor`]: "0x10de",
        [`${DRM}/card1/device/vendor`]: "0x1234",
        [`${DRM}/card2/device/revision`]: "0x00",
      }),
    );
    expect(gpus).toEqual([]);
    expect(readDrmGpus(fakeSysfs({}))).toEqual([]);
  });

  it("drops a load above 100 and values that are no counters", () => {
    const [amd] = readDrmGpus(
      fakeSysfs({
        [`${DRM}/card0/device/vendor`]: "0x1002",
        [`${DRM}/card0/device/gpu_busy_percent`]: "250",
        [`${DRM}/card0/device/mem_info_vram_used`]: "-1",
        [`${DRM}/card0/device/hwmon/hwmon1/temp1_input`]: "hot",
        [`${DRM}/card0/device/hwmon/hwmon1/temp1_label`]: "edge",
        [`${DRM}/card0/device/hwmon/hwmon1/temp2_input`]: "60000",
        [`${DRM}/card0/device/hwmon/hwmon1/temp2_label`]: null,
        [`${DRM}/card0/device/hwmon/hwmon1/temp3_input`]: null,
        [`${DRM}/card0/device/hwmon/hwmon1/temp3_label`]: "mem",
        [`${DRM}/card0/device/hwmon/hwmon1/power1_average`]: "lots",
      }),
    );
    expect(amd).toMatchObject({
      loadPercent: null,
      memUsedMb: null,
      tempC: null,
      memTempC: null,
      powerW: null,
    });
  });

  it("bounds the number of cards, whatever else the folder lists first", () => {
    const files: Record<string, string> = { [`${DRM}/version/x`]: "1" };
    for (let n = 0; n < 20; n++) files[`${DRM}/card${n}/device/vendor`] = "0x8086";
    expect(readDrmGpus(fakeSysfs(files))).toHaveLength(16);
  });

  it("takes only whole names as cards", () => {
    const gpus = readDrmGpus(
      fakeSysfs({
        [`${DRM}/xcard0/device/vendor`]: "0x8086",
        [`${DRM}/card0x/device/vendor`]: "0x8086",
        [`${DRM}/card0/device/vendor`]: "0x1002",
      }),
    );
    expect(gpus.map((gpu) => gpu.maker)).toEqual(["amd"]);
  });

  it("keeps a load of exactly 100", () => {
    const [amd] = readDrmGpus(
      fakeSysfs({
        [`${DRM}/card0/device/vendor`]: "0x1002",
        [`${DRM}/card0/device/gpu_busy_percent`]: "100",
      }),
    );
    expect(amd?.loadPercent).toBe(100);
  });

  it("accepts only whole numbers as counters, up to 15 digits", () => {
    const [amd] = readDrmGpus(
      fakeSysfs({
        [`${DRM}/card0/device/vendor`]: "0x1002",
        [`${DRM}/card0/device/mem_info_vram_used`]: "12abc",
        [`${DRM}/card0/device/mem_info_vram_total`]: "1".repeat(16),
      }),
    );
    expect(amd).toMatchObject({ memUsedMb: null, memTotalMb: null });
  });

  it("reads temperatures only from whole file names with a whole number of millidegrees", () => {
    const hw = `${DRM}/card0/device/hwmon/hwmon1`;
    const [amd] = readDrmGpus(
      fakeSysfs({
        [`${DRM}/card0/device/vendor`]: "0x1002",
        [`${DRM}/card0/device/hwmon/xhwmon0/power1_input`]: "1000000",
        [`${DRM}/card0/device/hwmon/hwmon1x/power1_input`]: "2000000",
        [`${hw}/temp1_input`]: "55000",
        [`${hw}/temp1_label`]: "edge",
        [`${hw}/xtemp1_input`]: "99000",
        [`${hw}/temp1_inputx`]: "99000",
        [`${hw}/temp2_input`]: "hot66000",
        [`${hw}/temp2_label`]: "junction",
        [`${hw}/temp10_input`]: "70000",
        [`${hw}/temp10_label`]: "mem",
      }),
    );
    expect(amd).toMatchObject({ tempC: 55, hotSpotC: null, memTempC: 70, powerW: null });
    const [second] = readDrmGpus(
      fakeSysfs({
        [`${DRM}/card0/device/vendor`]: "0x1002",
        [`${hw}/temp1_input`]: "55000x",
        [`${hw}/temp1_label`]: "edge",
      }),
    );
    expect(second?.tempC).toBeNull();
  });

  it("finds the hwmon chip of any number and ignores names that only contain one", () => {
    const [amd] = readDrmGpus(
      fakeSysfs({
        [`${DRM}/card0/device/vendor`]: "0x1002",
        [`${DRM}/card0/device/hwmon/xhwmon1/power1_input`]: "1000000",
        [`${DRM}/card0/device/hwmon/hwmon2x/power1_input`]: "2000000",
        [`${DRM}/card0/device/hwmon/hwmon10/power1_input`]: "50000000",
      }),
    );
    expect(amd?.powerW).toBe(50);
  });
});
