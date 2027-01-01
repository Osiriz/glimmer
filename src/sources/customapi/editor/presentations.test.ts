import { describe, expect, it } from "vitest";
import { CUSTOMAPI_UNIT_MAX_LENGTH, DOT_COLORS, NUMBER_LOOKS, PLAIN_FIGURE } from "../constants";
import { DisplaySchema } from "../model";
import type { Alert, NumberDisplay, NumberFormat, ValueDisplay } from "../model";
import { NO_ALERT, numberDisplay } from "../testData";
import {
  FORMATS,
  formatName,
  formatOf,
  historyOf,
  limitUnit,
  noteLimits,
  PRESENTATION_GROUPS,
  presentationOf,
  mixedUnits,
  patternOf,
  switchFormat,
  textsWithoutColor,
  thousandsIn,
  typedNumber,
  withColor,
  withPresentation,
} from "./presentations";
import { plainMatch } from "../pattern";
import type { Presentation } from "./presentations";

const TEXT: ValueDisplay = { kind: "text" };
const LOOKS = PRESENTATION_GROUPS.flatMap(({ looks }): Presentation[] => [...looks]);

describe("the looks of a value", () => {
  it.each([...LOOKS, "count" as const])("%s gives a display that has this look", (look) => {
    const display = withPresentation(TEXT, look, "ok", plainMatch);
    expect(DisplaySchema.safeParse(display).success).toBe(true);
    expect(presentationOf(display)).toBe(look);
  });

  it("are all there for a number", () => {
    expect(PRESENTATION_GROUPS[0].looks.toSorted()).toEqual(Object.keys(NUMBER_LOOKS).toSorted());
  });

  it("keep the format and the limits of a number", () => {
    const display = numberDisplay("figure", {
      format: { type: "bytes", unit: "B", perSecond: true },
      min: 1,
      max: 9,
      alert: { when: "below", warn: 3, critical: 2 },
    });
    expect(withPresentation(display, "graph", 5, plainMatch)).toEqual({ ...display, show: "graph" });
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
    expect(withPresentation(TEXT, "bar", value, plainMatch)).toEqual({
      kind: "number",
      show: "bar",
      format: { type: "plain", unit, factor: 1, decimals: null },
      min: null,
      max: null,
      alert: NO_ALERT,
      unknown: null,
    });
  });

  it("take the text of now as the good one", () => {
    expect(withPresentation(TEXT, "status", "running", plainMatch)).toEqual({
      kind: "status",
      good: "running",
    });
    expect(withPresentation(TEXT, "status", undefined, plainMatch)).toEqual({ kind: "status", good: "" });
    // A long text is cut to what can be saved.
    expect(
      DisplaySchema.safeParse(withPresentation(TEXT, "status", "x".repeat(5000), plainMatch)).success,
    ).toBe(true);
  });
});

describe("the expression of a text", () => {
  const pattern = "Phase (\\w+)";
  const TEXT_PART: ValueDisplay = { kind: "text", pattern };

  it("stays with every look of a text", () => {
    const status = withPresentation(TEXT_PART, "status", "Phase Rinse, 12 min", plainMatch);
    expect(status).toEqual({ kind: "status", good: "Rinse", pattern });
    expect(withPresentation(status, "text", "", plainMatch)).toEqual(TEXT_PART);
  });

  it("belongs to texts only", () => {
    expect(patternOf(withPresentation(TEXT_PART, "bar", 1, plainMatch))).toEqual({});
    expect([patternOf(TEXT), patternOf({ kind: "text", pattern: "" })]).toEqual([{}, {}]);
  });
});

describe("the history of a state", () => {
  it("stays with every look of a state, and with nothing else", () => {
    const state = { kind: "boolean", meaning: "good", history: true } as const;
    expect(withPresentation(state, "bad", true, plainMatch)).toEqual({ ...state, meaning: "bad" });
    expect(withPresentation(state, "status", "ok", plainMatch)).toEqual({
      kind: "status",
      good: "ok",
      history: true,
    });
    expect(withPresentation(state, "text", "ok", plainMatch)).toEqual({ kind: "text" });
    expect(historyOf({ kind: "boolean", meaning: "good" })).toEqual({});
  });
});

describe("the formats of a number", () => {
  it.each(FORMATS)("%s is found again", (name) => {
    expect(formatName(formatOf(name))).toBe(name);
  });

  it("are what the card reads", () => {
    expect(formatOf("plain")).toEqual({ type: "plain", unit: "", factor: 1, decimals: null });
    expect(formatOf("bytes")).toEqual({ type: "bytes", unit: "B", perSecond: false });
    expect(formatOf("kilobytes")).toEqual({ type: "bytes", unit: "KB", perSecond: false });
    expect(formatOf("gigabytes")).toEqual({ type: "bytes", unit: "GB", perSecond: false });
    expect(formatOf("gigabytesPerSecond")).toEqual({ type: "bytes", unit: "GB", perSecond: true });
    expect(formatOf("bytesPerSecond")).toEqual({ type: "bytes", unit: "B", perSecond: true });
    expect(formatOf("megabytesPerSecond")).toEqual({ type: "bytes", unit: "MB", perSecond: true });
    expect(formatOf("min")).toEqual({ type: "duration", unit: "min" });
  });
});

describe("switchFormat", () => {
  const PLAIN = { type: "plain", unit: "kW", factor: 0.001, decimals: 2 } as const;

  it("has the unit, the factor and the decimals again after a detour", () => {
    const kept = new Map();
    const bytes = switchFormat(PLAIN, "bytes", kept, "a");
    expect(bytes).toEqual(formatOf("bytes"));
    const hours = switchFormat(bytes, "h", kept, "a");
    expect(hours).toEqual(formatOf("h"));
    expect(switchFormat(hours, "plain", kept, "a")).toEqual(PLAIN);
  });

  it("starts anew for a value that was never plain", () => {
    const kept = new Map([["a", PLAIN]]);
    expect(switchFormat(formatOf("bytes"), "plain", kept, "b")).toEqual(formatOf("plain"));
  });
});

describe("mixedUnits", () => {
  it("names the units of texts that do not have the same one", () => {
    expect(mixedUnits(["900 MB", "2 GB", "1 GB", 5, "7", null, undefined])).toEqual(["MB", "GB"]);
  });

  it("finds nothing with one unit or none", () => {
    expect(mixedUnits(["900 MB", "2MB", "7", 5])).toEqual([]);
    expect(mixedUnits(["ok", "failed"])).toEqual([]);
    expect(mixedUnits(["2.5e10 B", "-1e+3 B", "7 B"])).toEqual([]);
  });
});

describe("thousandsIn", () => {
  it.each([
    ["1.000", 1, 1000],
    [" 12,500 ", 12.5, 12500],
    ["-1.234", -1.234, -1234],
    ["+999.999", 999.999, 999999],
  ])("sees that %j can be meant in two ways", (text, read, thousands) => {
    expect(thousandsIn(text)).toEqual({ read, thousands });
    expect(typedNumber(text)).toBe(read);
  });

  it.each(["", "1000", "0.001", "1.5", "1.0000", "1234.567", "1.000.000", "1.000 W", "abc"])(
    "has nothing to say about %j",
    (text) => {
      expect(thousandsIn(text)).toBeNull();
    },
  );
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
    [".25", 0.25],
    ["1e3", 1000],
    ["1e12", 1e12],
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

/**
 * A number with some options of its own.
 * @param changes the options
 * @returns the display
 */
const number = (changes: Partial<NumberDisplay>): NumberDisplay => ({ ...PLAIN_FIGURE, ...changes });

describe("limitUnit", () => {
  it.each<[NumberFormat, string]>([
    [PLAIN_FIGURE.format, ""],
    [{ type: "plain", unit: "W", factor: 1, decimals: null }, ""],
    [formatOf("bytes"), "B"],
    [formatOf("bytesPerSecond"), "B/s"],
    [formatOf("kilobytesPerSecond"), "KB/s"],
    [formatOf("megabytes"), "MB"],
    [formatOf("ms"), "s"],
    [formatOf("h"), "s"],
  ])("names the unit of the limits of %o", (format, unit) => {
    expect(limitUnit(format)).toBe(unit);
  });
});

/**
 * Change the format of a number once.
 * @param display the display before
 * @param next the new format
 * @returns whether its limits count in another unit then
 */
const isNoted = (display: NumberDisplay, next: NumberFormat): boolean => {
  const typedFor = new Map<string, NumberFormat>();
  noteLimits(display, next, typedFor, "a");
  return typedFor.has("a");
};

describe("noteLimits", () => {
  const alert: Alert = { when: "above", warn: 80, critical: null };

  it("notes limits that count in another unit", () => {
    expect(isNoted(number({ alert }), formatOf("gigabytes"))).toBe(true);
    expect(isNoted(number({ alert: { ...alert, warn: null, critical: 5 } }), formatOf("s"))).toBe(true);
    expect(isNoted(number({ show: "bar", max: 5 }), formatOf("bytes"))).toBe(true);
    expect(isNoted(number({ show: "graph", min: 5 }), formatOf("bytes"))).toBe(true);
    // Both are typed in seconds, but the value is another one.
    expect(isNoted(number({ alert, format: formatOf("ms") }), formatOf("h"))).toBe(true);
  });

  it("notes nothing without limits that can be seen", () => {
    expect(isNoted(number({}), formatOf("bytes"))).toBe(false);
    expect(isNoted(number({ min: 1, max: 5 }), formatOf("bytes"))).toBe(false);
  });

  it("forgets it when the format is the one they were typed for again", () => {
    const typedFor = new Map<string, NumberFormat>();
    noteLimits(number({ alert }), formatOf("bytes"), typedFor, "a");
    noteLimits(number({ alert, format: formatOf("bytes") }), formatOf("gigabytes"), typedFor, "a");
    expect(typedFor.get("a")).toEqual(PLAIN_FIGURE.format);
    noteLimits(number({ alert, format: formatOf("gigabytes") }), formatOf("plain"), typedFor, "a");
    expect(typedFor.has("a")).toBe(false);
  });
});

/**
 * The texts that get a colour of their own at the start.
 * @param values the values of the sample
 * @returns the texts
 */
function firstTexts(values: readonly string[]): readonly string[] {
  const display = withPresentation(TEXT, "colors", values[0], plainMatch, values);
  return display.kind === "colors" ? display.colors.map(({ text }) => text) : [];
}

describe("a text as a coloured dot", () => {
  const pattern = "\\[(\\w+)\\]";
  const VALUES = ["[HIGH] a", "[high] b", "no level", undefined, "[low] c"];

  it("starts with the texts of the sample, each in a colour of its own", () => {
    const display = withPresentation({ kind: "text", pattern }, "colors", VALUES[0], plainMatch, VALUES);
    expect(display).toEqual({
      kind: "colors",
      colors: [
        { text: "HIGH", color: "red" },
        { text: "low", color: "orange" },
      ],
      other: "gray",
      pattern,
    });
    expect(DisplaySchema.safeParse(display).success).toBe(true);
    expect(withPresentation(display, "colors", "x", plainMatch)).toBe(display);
    expect(withPresentation(display, "text", "x", plainMatch)).toEqual({ kind: "text", pattern });
  });

  it("takes up to six texts of up to 24 characters for states", () => {
    const values = ["a", "b", "c", "d", "e", "f".repeat(24)];
    expect(firstTexts(values)).toEqual(values);
    expect(firstTexts(["ok", "f".repeat(25)])).toEqual([""]);
  });

  it.each([
    [["a title that is much too long to be a state"]],
    [["a", "b", "c", "d", "e", "f", "g"]],
    [[undefined]],
  ])("starts empty for %j", (values) => {
    expect(withPresentation(TEXT, "colors", values[0], plainMatch, values)).toEqual({
      kind: "colors",
      colors: [{ text: "", color: "red" }],
      other: "gray",
    });
  });

  it("takes over a status dot and its history", () => {
    const status = { kind: "status", good: "ok", history: true } as const;
    const colors = { colors: [{ text: "ok", color: "green" }], other: "red", history: true };
    expect(withPresentation(status, "colors", "ok", plainMatch)).toEqual({ kind: "colors", ...colors });
  });

  it("offers the texts that have no colour yet", () => {
    const colors = [{ text: " High ", color: "red" }] as const;
    expect(textsWithoutColor(colors, VALUES, pattern, plainMatch)).toEqual(["low"]);
  });

  it("is gray when every colour is used", () => {
    const all = DOT_COLORS.map((color) => ({ text: color, color }));
    expect(withColor(all, "x").at(-1)).toEqual({ text: "x", color: "gray" });
  });
});

describe("texts for colours from one value", () => {
  it("starts with the value when no other values are given", () => {
    const display = withPresentation({ kind: "text" }, "colors", "eco", plainMatch);
    expect(display).toMatchObject({ colors: [{ text: "eco" }] });
  });

  it("offers nothing for a value the expression finds nothing in", () => {
    expect(textsWithoutColor([], ["abc"], "\\d+", plainMatch)).toEqual([]);
  });
});
