import { describe, expect, it } from "vitest";
import { digitGroups } from "../testUtils";
import { TURING_3_5_SIZE } from "../shared/display/panelDriver";
import { clampBrightness, describeOrientation, formatBrightnessReadout } from "./format";

describe("format", () => {
  it("formats the brightness readout with the hardware maximum", () => {
    expect(digitGroups(formatBrightnessReadout(15))).toEqual(["15", "60"]);
    expect(digitGroups(formatBrightnessReadout("60"))).toEqual(["60", "60"]);
  });

  it.each([
    ["portrait", "320×480"],
    ["reverse_portrait", "320×480"],
    ["landscape", "480×320"],
    ["reverse_landscape", "480×320"],
  ])("resolves the orientation %s", (value, resolution) => {
    expect(describeOrientation(value, TURING_3_5_SIZE).resolution).toBe(resolution);
  });

  it.each([
    ["portrait", "600×1024"],
    ["reverse_portrait", "600×1024"],
    ["landscape", "1024×600"],
    ["reverse_landscape", "1024×600"],
  ])("resolves the orientation %s of a bigger display", (value, resolution) => {
    expect(describeOrientation(value, { width: 600, height: 1024 }).resolution).toBe(resolution);
  });

  it("labels reversed orientations like their base orientation", () => {
    const portrait = describeOrientation("portrait", TURING_3_5_SIZE).label;
    const landscape = describeOrientation("landscape", TURING_3_5_SIZE).label;
    expect(portrait).not.toBe("");
    expect(portrait).not.toBe(landscape);
    expect(describeOrientation("reverse_portrait", TURING_3_5_SIZE).label).toBe(portrait);
    expect(describeOrientation("reverse_landscape", TURING_3_5_SIZE).label).toBe(landscape);
  });

  it("clamps brightness to 0..max", () => {
    expect(clampBrightness(100)).toBe(60);
    expect(clampBrightness(-5)).toBe(0);
    expect(clampBrightness(33)).toBe(33);
  });
});

describe("format labels", () => {
  it("labels the landscape orientation with a text", () => {
    expect(describeOrientation("landscape", TURING_3_5_SIZE).label).not.toBe("");
  });
});
