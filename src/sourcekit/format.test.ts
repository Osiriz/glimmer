import { describe, expect, it } from "vitest";
import { digitGroups } from "../testUtils";
import {
  PLACEHOLDER,
  clampPercent,
  formatClock,
  formatCount,
  formatInteger,
  formatPercent,
  formatQuantity,
  formatTemp,
  usageLevel,
} from "./format";

describe("formatPercent", () => {
  it("rounds to whole percent", () => {
    expect(digitGroups(formatPercent(64.4))).toEqual(["64"]);
    expect(digitGroups(formatPercent(64.5))).toEqual(["65"]);
    expect(digitGroups(formatPercent(0))).toEqual(["0"]);
  });
});

describe("usageLevel", () => {
  it("warns from 75 % and turns critical from 90 %", () => {
    expect(usageLevel(0)).toBe("normal");
    expect(usageLevel(74.9)).toBe("normal");
    expect(usageLevel(75)).toBe("warn");
    expect(usageLevel(89.9)).toBe("warn");
    expect(usageLevel(90)).toBe("critical");
    expect(usageLevel(100)).toBe("critical");
  });
});

describe("formatTemp", () => {
  it("rounds to whole degrees", () => {
    expect(digitGroups(formatTemp(48))).toEqual(["48"]);
    expect(digitGroups(formatTemp(47.6))).toEqual(["48"]);
    expect(digitGroups(formatTemp(0))).toEqual(["0"]);
  });

  it("returns the placeholder when unknown", () => {
    expect(formatTemp(null)).toBe(PLACEHOLDER);
    expect(digitGroups(formatTemp(null))).toEqual([]);
  });
});

describe("clampPercent", () => {
  it("limits to 0-100 and treats non-finite input as 0", () => {
    expect(clampPercent(42)).toBe(42);
    expect(clampPercent(-3)).toBe(0);
    expect(clampPercent(140)).toBe(100);
    expect(clampPercent(Number.NaN)).toBe(0);
    expect(clampPercent(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe("formatInteger", () => {
  it("groups the thousands of a count", () => {
    expect(digitGroups(formatInteger(1234))).toEqual(["1", "234"]);
    expect(digitGroups(formatInteger(101))).toEqual(["101"]);
  });
});

describe("formatCount", () => {
  it("groups the thousands and gets compact when the figure is long", () => {
    expect(digitGroups(formatCount(9_999_999))).toEqual(["9", "999", "999"]);
    expect(digitGroups(formatCount(12_345_678))).toEqual(["12", "3"]);
  });
});

describe("formatClock", () => {
  it("is a 24 hour clock time", () => {
    const now = Date.UTC(2026, 11, 10, 12, 0, 0);
    expect(formatClock(now)).toMatch(/^\d\d:\d\d$/);
    expect(formatClock(now + 60_000)).not.toBe(formatClock(now));
  });
});

describe("formatQuantity", () => {
  it("picks the singular for exactly one", () => {
    const one = formatQuantity(1, "Disk", "Disks");
    const many = formatQuantity(6, "Disk", "Disks");
    expect(digitGroups(one)).toEqual(["1"]);
    expect(digitGroups(many)).toEqual(["6"]);
    expect(one).toContain("Disk");
    expect(one).not.toContain("Disks");
    expect(many).toContain("Disks");
    expect(formatQuantity(0, "Disk", "Disks")).toContain("Disks");
  });
});
