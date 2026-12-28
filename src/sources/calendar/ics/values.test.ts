import { describe, expect, it } from "vitest";
import { parseDuration, parseMoment, parseOffset } from "./values";
import { UTC } from "./zones";
import type { Zone } from "./zones";

const ZONE: Zone = { offsetAt: () => 3_600_000 };
const read = (text: string) => parseMoment(text, ZONE, UTC);

describe("parseMoment", () => {
  it("reads the three forms", () => {
    expect(read("20261225")).toEqual({ wall: Date.UTC(2026, 11, 25), day: true, zone: null });
    expect(read(" 20261225T093015 ")).toEqual({
      wall: Date.UTC(2026, 11, 25, 9, 30, 15),
      day: false,
      zone: ZONE,
    });
    expect(read("20261225t093000z")).toEqual({ wall: Date.UTC(2026, 11, 25, 9, 30), day: false, zone: UTC });
    expect(parseMoment("20261225T093000", null, UTC)?.zone).toBeNull();
  });

  it("reads a time without seconds and a leap second", () => {
    expect(read("20261225T0930")?.wall).toBe(Date.UTC(2026, 11, 25, 9, 30));
    expect(read("20161231T235960Z")?.wall).toBe(Date.UTC(2016, 11, 31, 23, 59, 59));
  });

  it.each([
    "",
    "2026-12-25",
    "20261301",
    "20260001",
    "20261200",
    "20260229",
    "20261225T240000",
    "20261225T096000",
    "20261225T093061",
    "20261225T",
    "20261225Z",
    "120261225",
    "today",
  ])("refuses %j", (text) => {
    expect(read(text)).toBeNull();
  });
});

describe("parseDuration", () => {
  it.each([
    ["P2W", 14, 0],
    ["P1DT2H3M4S", 1, 7_384_000],
    ["+PT90M", 0, 5_400_000],
    ["pt15m", 0, 900_000],
    ["-P1D", 0, 0],
    [" P10W12DT24H1440M86400S ", 82, 259_200_000],
  ])("reads %s", (text, days, ms) => {
    expect(parseDuration(text)).toEqual({ days, ms });
  });

  it.each(["", "1D", "P1H", "PT1D", "P99999999999D", "XP1D"])("refuses %j", (text) => {
    expect(parseDuration(text)).toBeNull();
  });
});

describe("parseOffset", () => {
  it("reads hours, minutes and seconds", () => {
    expect(parseOffset("+0530")).toBe(19_800_000);
    expect(parseOffset(" -0500 ")).toBe(-18_000_000);
    expect(parseOffset("+005328")).toBe(3_208_000);
  });

  it("refuses anything else", () => {
    expect(parseOffset("")).toBeNull();
    for (const text of ["0100", "x+0100", "+0100x"]) expect(parseOffset(text)).toBeNull();
  });
});
