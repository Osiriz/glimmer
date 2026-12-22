import { describe, expect, it } from "vitest";
import { formatBytes, formatCapacityPair, formatRatio, formatUptime } from "./format";
import { digitGroups } from "../../testUtils";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const GB = 1024 ** 3;
const TB = 1024 ** 4;

// The unit symbol at the end of a size text.
function unitOf(text: string): string | undefined {
  return text.match(/[A-Z]+$/)?.[0];
}

describe("formatBytes", () => {
  it("scales to binary units and shows one decimal from GB up", () => {
    expect(digitGroups(formatBytes(37.1 * GB))).toEqual(["37", "1"]);
    expect(unitOf(formatBytes(37.1 * GB))).toBe("GB");
    expect(digitGroups(formatBytes(28.4 * TB))).toEqual(["28", "4"]);
    expect(unitOf(formatBytes(28.4 * TB))).toBe("TB");
  });

  it("drops a trailing .0", () => {
    expect(digitGroups(formatBytes(420 * GB))).toEqual(["420"]);
    expect(digitGroups(formatBytes(64 * GB))).toEqual(["64"]);
    expect(digitGroups(formatBytes(40 * TB))).toEqual(["40"]);
  });

  it("uses a decimal point and whole numbers below GB", () => {
    expect(formatBytes(37.1 * GB)).toMatch(/^\d+\.\d [A-Z]+$/);
    expect(digitGroups(formatBytes(1536 * 1024))).toEqual(["2"]);
    expect(unitOf(formatBytes(1536 * 1024))).toBe("MB");
    expect(digitGroups(formatBytes(2048))).toEqual(["2"]);
    expect(unitOf(formatBytes(2048))).toBe("KB");
    expect(digitGroups(formatBytes(512))).toEqual(["512"]);
    expect(unitOf(formatBytes(512))).toBe("B");
  });

  it("treats zero, negative and non-finite sizes as 0 B", () => {
    for (const value of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(digitGroups(formatBytes(value))).toEqual(["0"]);
      expect(unitOf(formatBytes(value))).toBe("B");
    }
  });

  it("moves to the next unit when rounding reaches 1024", () => {
    const text = formatBytes(1023.99 * GB);
    expect(unitOf(text)).toBe("TB");
    expect(digitGroups(text)).toEqual(["1"]);
    expect(unitOf(formatBytes(1023.9 * 1024))).toBe("MB");
  });

  it("stays in the largest unit for huge sizes", () => {
    const text = formatBytes(5000 * 1024 ** 5);
    expect(unitOf(text)).toBe("PB");
    expect(digitGroups(text)).toEqual(["5000"]);
    expect(unitOf(formatBytes(1023.99 * 1024 ** 5))).toBe("PB");
  });
});

describe("formatCapacityPair", () => {
  it("shows the unit once when both sizes share it", () => {
    const text = formatCapacityPair(28.4 * TB, 40 * TB);
    expect(digitGroups(text)).toEqual(["28", "4", "40"]);
    expect(text.match(/[A-Z]+/g)).toEqual(["TB"]);
  });

  it("shows both units when they differ", () => {
    const text = formatCapacityPair(420 * GB, 2 * TB);
    expect(digitGroups(text)).toEqual(["420", "2"]);
    expect(text.match(/[A-Z]+/g)).toEqual(["GB", "TB"]);
  });
});

describe("formatUptime", () => {
  const boot = Date.parse("2026-11-01T00:00:00Z");

  it("shows days and hours from one day on", () => {
    expect(digitGroups(formatUptime(boot, boot + 18 * DAY + 4 * HOUR + 59 * MIN))).toEqual(["18", "4"]);
    expect(digitGroups(formatUptime(boot, boot + DAY))).toEqual(["1", "0"]);
  });

  it("shows hours and minutes below one day", () => {
    expect(digitGroups(formatUptime(boot, boot + 4 * HOUR + 12 * MIN))).toEqual(["4", "12"]);
    expect(digitGroups(formatUptime(boot, boot + 23 * HOUR + 59 * MIN))).toEqual(["23", "59"]);
    expect(digitGroups(formatUptime(boot, boot + HOUR))).toEqual(["1", "0"]);
  });

  it("shows minutes only below one hour and has minute resolution", () => {
    expect(digitGroups(formatUptime(boot, boot + 12 * MIN + 59_000))).toEqual(["12"]);
    expect(digitGroups(formatUptime(boot, boot + 59 * MIN))).toEqual(["59"]);
    expect(digitGroups(formatUptime(boot, boot + 30_000))).toEqual(["0"]);
  });

  it("never goes negative when the boot time lies in the future", () => {
    expect(digitGroups(formatUptime(boot + HOUR, boot))).toEqual(["0"]);
  });
});

describe("formatRatio", () => {
  it("carries both numbers", () => {
    expect(digitGroups(formatRatio(14, 16))).toEqual(["14", "16"]);
    expect(digitGroups(formatRatio(0, 0))).toEqual(["0", "0"]);
  });
});
