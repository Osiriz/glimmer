import { describe, expect, it } from "vitest";
import type { DataValue } from "./answer";
import { booleanOf, detectDisplay, numberOf, timeOf } from "./values";

describe("numberOf", () => {
  it.each<[DataValue | undefined, number | null]>([
    ["1,5", 1.5],
    [".25", 0.25],
    [21.5, 21.5],
    [" -3 ", -3],
    ["+.5", 0.5],
    ["1e3", 1000],
    ["23.5 °C", 23.5],
    ["23,5 °C", 23.5],
    ["76%", 76],
    ["1,234", null],
    ["1.234", 1.234],
    ["1.234 kWh", 1.234],
    ["1,234 kWh", null],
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
    ["-1.5e-3", -0.0015],
    ["5.", 5],
    ["-3,25 °C", -3.25],
    ["12.", 12],
    ["1,2.3", null],
    ["12/2026", null],
    ["12-30", null],
    ["v12", null],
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
    ["yes", true],
    ["true", true],
    ["1", true],
    [false, false],
    [" no ", false],
    ["0", false],
    ["off", false],
    ["False", false],
    [["on"], null],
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
    ["Version 2026-12-25 10:00", null],
    ["2026-12-25 10:00 (late)", null],
    ["1766000000.25", 1_766_000_000_250],
    ["1766000000 s", null],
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
    // The oldest and the newest time, and where a Unix time changes from seconds to milliseconds.
    [Date.UTC(1990, 0, 1) / 1000, Date.UTC(1990, 0, 1)],
    [Date.UTC(1990, 0, 1) / 1000 - 1, null],
    [Date.UTC(2100, 0, 1) - 1, Date.UTC(2100, 0, 1) - 1],
    [Date.UTC(2100, 0, 1), null],
    [1e11, null],
    [` ${noon / 1000}.5 `, noon + 500],
    [`${noon}000`, null],
    [`at ${noon}`, null],
    ["2026-12-25T12:00Z", noon],
    ["2026-12-25T13:00:00,000+0100", noon],
    ["2026-12-25T12:00:00.000Z, about", null],
    ["on 2026-12-25T12:00:00Z", null],
    ["25 Dec 2026 12:00:00 GMT", noon],
    ["until 25 Dec 2026 12:00:00 GMT", null],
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
    ["code", " -07", "text"],
    ["power", " 0.5 ", "number"],
    ["power", "100", "number"],
    ["power", "1e12", "number"],
    ["power", "1e-12", "number"],
    ["ok", " false ", "boolean"],
    ["mode", "true north", "text"],
    ["mode", "untrue", "text"],
    ["mode", "v2", "text"],
    ["created_at", 1_798_200_000, "time"],
    ["changedAt", 1_798_200_000, "time"],
    ["_attempts", 1_798_200_000, "number"],
    ["Attempts", 1_798_200_000, "number"],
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

  it("starts with a plain figure and with how long ago a time was", () => {
    expect(detectDisplay("power", 5)).toMatchObject({ show: "figure", format: { type: "plain", unit: "" } });
    expect(detectDisplay("value", "2026-12-25")).toEqual({ kind: "time", show: "relative" });
  });

  it("takes true as bad news for a fault", () => {
    expect(detectDisplay("grid_ok", true)).toEqual({ kind: "boolean", meaning: "good" });
    expect(detectDisplay("FaultActive", false)).toEqual({ kind: "boolean", meaning: "bad" });
  });
});

describe("numbers that are not what they look like", () => {
  it.each<[string, number | null]>([
    ["0x1F", null],
    ["-0XfF", null],
    ["5E3 W", 5000],
    ["2,5e3 Hz", 2500],
    ["5e-1 V", 0.5],
    ["5e3 4", null],
    ["1e12 W", 1e12],
    ["1e-12 3", null],
    ["5kW", 5],
    ["21.5°C", 21.5],
    ["12 %", 12],
    ["3h", 3],
    ["5 EUR", 5],
    ["5e", 5],
    ["5eV", 5],
    ["0 x", 0],
    ["12345678901234567890", 12345678901234567000],
  ])("reads %j as %j", (value, expected) => {
    expect(numberOf(value)).toBe(expected);
  });

  it("starts a whole number with more digits than a number holds as a text", () => {
    expect(detectDisplay("serial", "12345678901234567890")?.kind).toBe("text");
    expect(detectDisplay("serial", "-12345678901234567890")?.kind).toBe("text");
    expect(detectDisplay("serial", "9007199254740991")?.kind).toBe("number");
  });
});

it("takes only a whole text for a date", () => {
  expect(timeOf("#2026-12-25")).toBeNull();
  expect(timeOf("1 Jan 2026 10:5")).toBeNull();
  expect(timeOf("2026-12-25(x)")).toBeNull();
  // Nine digits at the end are a fraction of a second here, not a Unix time.
  expect(timeOf("2026-12-25T10:00:00.123456789")).not.toBeNull();
});
