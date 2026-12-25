import { describe, expect, it } from "vitest";
import type { DataValue } from "./answer";
import { booleanOf, detectDisplay, numberOf, timeOf } from "./values";

describe("numberOf", () => {
  it.each<[DataValue | undefined, number | null]>([
    [21.5, 21.5],
    [" -3 ", -3],
    ["+.5", 0.5],
    ["1e3", 1000],
    ["23.5 °C", 23.5],
    ["23,5 °C", 23.5],
    ["76%", 76],
    ["1,234", null],
    ["1.234", 1.234],
    ["1.2.3", null],
    // The start of something longer is not its value.
    ["1 234", null],
    ["1 234,5 kWh", null],
    ["1'234", null],
    ["1’234", null],
    ["12:30", null],
    ["2026-12-25", null],
    ["3/4", null],
    ["5 d 3 h", 5],
    ["21 °C", 21],
    ["abc", null],
    ["", null],
    [true, null],
    [null, null],
    [undefined, null],
    [[1], null],
    ["1e999", null],
  ])("reads %j as %j", (value, expected) => {
    expect(numberOf(value)).toBe(expected);
  });
});

describe("booleanOf", () => {
  it.each<[DataValue | undefined, boolean | null]>([
    [true, true],
    ["ON", true],
    [1, true],
    [false, false],
    [" no ", false],
    ["0", false],
    ["maybe", null],
    [2, null],
    [null, null],
    [undefined, null],
    [{}, null],
  ])("reads %j as %j", (value, expected) => {
    expect(booleanOf(value)).toBe(expected);
  });
});

describe("timeOf", () => {
  const noon = Date.UTC(2026, 11, 25, 12);

  it.each<[DataValue | undefined, number | null]>([
    ["2026-12-25T12:00:00Z", noon],
    ["2026-12-25T13:00:00+01:00", noon],
    ["2026-12-25 12:00:00 Z", noon],
    ["Fri, 25 Dec 2026 12:00:00 GMT", noon],
    [noon / 1000, noon],
    [noon, noon],
    [String(noon / 1000), noon],
    ["2026-13-45T00:00:00Z", null],
    ["12:30", null],
    [42, null],
    [1e20, null],
    [true, null],
    [undefined, null],
  ])("reads %j as %j", (value, expected) => {
    expect(timeOf(value)).toBe(expected);
  });

  it("takes a time without a zone and a date alone as local", () => {
    expect(timeOf("2026-12-25 08:30")).toBe(new Date(2026, 11, 25, 8, 30).getTime());
    expect(timeOf("2026-12-25")).toBe(new Date(2026, 11, 25).getTime());
  });
});

describe("detectDisplay", () => {
  it.each<[string, DataValue, string | undefined]>([
    ["power", 2840, "number"],
    ["power", "2840", "number"],
    ["code", "007", "text"],
    ["mode", "eco", "text"],
    ["mode", null, "text"],
    ["ok", "True", "boolean"],
    ["rooms", [], "count"],
    ["inverter", {}, undefined],
    ["value", "2026-12-25T12:00:00Z", "time"],
    ["last_seen", 1_798_200_000, "time"],
    ["counter", 1_798_200_000, "number"],
  ])("shows %s with %j as %s", (name, value, kind) => {
    expect(detectDisplay(name, value)?.kind).toBe(kind);
  });

  it("takes true as bad news for a fault", () => {
    expect(detectDisplay("grid_ok", true)).toEqual({ kind: "boolean", meaning: "good" });
    expect(detectDisplay("FaultActive", false)).toEqual({ kind: "boolean", meaning: "bad" });
  });
});
