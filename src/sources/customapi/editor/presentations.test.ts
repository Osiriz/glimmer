import { describe, expect, it } from "vitest";
import { CUSTOMAPI_UNIT_MAX_LENGTH, DisplaySchema } from "../model";
import type { Display } from "../model";
import { NO_ALERT, numberDisplay } from "../testData";
import {
  FORMATS,
  formatName,
  formatOf,
  PRESENTATION_GROUPS,
  presentationOf,
  typedNumber,
  withPresentation,
} from "./presentations";

const TEXT: Display = { kind: "text" };
const LOOKS = PRESENTATION_GROUPS.flatMap(({ looks }) => [...looks]);

describe("the looks of a value", () => {
  it.each(LOOKS)("%s gives a display that has this look", (look) => {
    const display = withPresentation(TEXT, look, "ok");
    expect(DisplaySchema.safeParse(display).success).toBe(true);
    expect(presentationOf(display)).toBe(look);
  });

  it("keep the format and the limits of a number", () => {
    const display = numberDisplay("figure", {
      format: { type: "bytes", perSecond: true },
      min: 1,
      max: 9,
      alert: { when: "below", warn: 3, critical: 2 },
    });
    expect(withPresentation(display, "graph", 5)).toEqual({ ...display, show: "graph" });
  });

  it.each([
    [" 24.6 °C", "°C"],
    ["5 m3", "m3"],
    ["-3,5e2 kWh", "kWh"],
    ["12", ""],
    ["eco", ""],
    [12, ""],
    [undefined, ""],
    [`5 ${"u".repeat(CUSTOMAPI_UNIT_MAX_LENGTH)}`, "u".repeat(CUSTOMAPI_UNIT_MAX_LENGTH)],
    [`5 ${"u".repeat(CUSTOMAPI_UNIT_MAX_LENGTH + 1)}`, ""],
  ])("take the unit out of %j when it becomes a number", (value, unit) => {
    expect(withPresentation(TEXT, "bar", value)).toEqual({
      kind: "number",
      show: "bar",
      format: { type: "plain", unit, factor: 1, decimals: null },
      min: null,
      max: null,
      alert: NO_ALERT,
    });
  });

  it("take the text of now as the good one", () => {
    expect(withPresentation(TEXT, "status", "running")).toEqual({ kind: "status", good: "running" });
    expect(withPresentation(TEXT, "status", undefined)).toEqual({ kind: "status", good: "" });
  });
});

describe("the formats of a number", () => {
  it.each(FORMATS)("%s is found again", (name) => {
    expect(formatName(formatOf(name))).toBe(name);
  });

  it("are what the card reads", () => {
    expect(formatOf("plain")).toEqual({ type: "plain", unit: "", factor: 1, decimals: null });
    expect(formatOf("bytes")).toEqual({ type: "bytes", perSecond: false });
    expect(formatOf("bytesPerSecond")).toEqual({ type: "bytes", perSecond: true });
    expect(formatOf("min")).toEqual({ type: "duration", unit: "min" });
  });
});

describe("typedNumber", () => {
  it.each([
    ["", null],
    ["  ", null],
    [" 12 ", 12],
    ["0,001", 0.001],
    ["-1.5", -1.5],
    [".5", 0.5],
    ["5.", 5],
    ["1e3", 1000],
    ["abc", undefined],
    ["1.000,5", undefined],
    ["1e999", undefined],
    ["0x10", undefined],
    ["Infinity", undefined],
    [",", undefined],
  ])("reads %j as %s", (text, expected) => {
    expect(typedNumber(text)).toBe(expected);
  });
});
