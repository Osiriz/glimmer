import { describe, expect, it } from "vitest";
import type { Alert, Display, NumberFormat } from "../model";
import { pathOf } from "../testData";
import { PLAIN_FIGURE } from "../values";
import { firstProblem, limitUnit, problemsOf } from "./checks";
import { NEW_DRAFT } from "./draft";
import type { CardDraft, Draft } from "./draft";
import { formatOf } from "./presentations";
import type { NumberDisplay } from "./presentations";

/**
 * A number with some options of its own.
 * @param changes the options
 * @returns the display
 */
function number(changes: Partial<NumberDisplay>): NumberDisplay {
  return { ...PLAIN_FIGURE, ...changes };
}

/**
 * The texts of the problems of a display.
 * @param display the display
 * @returns the keys of the texts
 */
function textsOf(display: Display): string[] {
  return problemsOf(display).map(({ text }) => text);
}

/**
 * A card with single values.
 * @param displays how they are shown
 * @returns the card
 */
function values(...displays: Display[]): CardDraft {
  const fields = displays.map((display, index) => ({ label: "", path: pathOf(`v${index}`), display }));
  return { type: "values", title: "", fields };
}

/**
 * A card with a list.
 * @param display how the value of a row is shown, null for names only
 * @returns the card
 */
function list(display: Display | null): CardDraft {
  const value = display && { path: pathOf("load"), display };
  return { type: "list", title: "", path: [], name: [], value };
}

/**
 * A draft with some cards.
 * @param cards the cards
 * @returns the draft
 */
function draft(...cards: CardDraft[]): Draft {
  return { ...NEW_DRAFT, cards };
}

const REVERSED_BAR = number({ show: "bar", min: 100, max: 50 });
const FINE = number({ show: "bar", min: 0, max: 50 });

describe("problemsOf", () => {
  it.each([
    [100, 50],
    [50, 50],
    // Against the ends a bar has without limits.
    [150, null],
    [100, null],
    [null, -5],
    [null, 0],
  ])("refuses a bar that is empty at %s and full at %s", (min, max) => {
    expect(problemsOf(number({ show: "bar", min, max }))).toEqual([
      {
        text: "customapi.barRange",
        values: { from: min ?? 0, to: max ?? 100 },
        controls: ["customapi.barEmpty", "customapi.barFull"],
      },
    ]);
  });

  it.each([
    [null, null],
    [50, 100],
    [-20, -10],
    [99.9, null],
    [null, 0.1],
  ])("takes a bar that is empty at %s and full at %s", (min, max) => {
    expect(problemsOf(number({ show: "bar", min, max }))).toEqual([]);
  });

  it("refuses an axis only when both ends are set and the wrong way round", () => {
    for (const [min, max] of [
      [100, 50],
      [50, 50],
    ] as const) {
      expect(problemsOf(number({ show: "graph", min, max }))).toEqual([
        {
          text: "customapi.axisRange",
          values: { from: min, to: max },
          controls: ["customapi.axisFrom", "customapi.axisTo"],
        },
      ]);
    }
    for (const [min, max] of [
      [150, null],
      [null, -5],
      [null, null],
      [50, 100],
    ] as const) {
      expect(problemsOf(number({ show: "graph", min, max }))).toEqual([]);
    }
  });

  it("ignores the range of a plain figure, which has none on the card", () => {
    expect(problemsOf(number({ show: "figure", min: 100, max: 50 }))).toEqual([]);
  });

  it.each<[Alert["when"], number | null, number | null, boolean]>([
    ["above", 70, 90, true],
    ["above", 90, 70, false],
    ["above", 90, 90, false],
    ["below", 20, 10, true],
    ["below", 10, 20, false],
    ["below", 10, 10, false],
    ["above", 90, null, true],
    ["above", null, 70, true],
    ["above", null, -5, true],
    ["below", null, 5, true],
    ["below", null, null, true],
  ])("a warning %s %s, critical at %s: fine is %s", (when, warn, critical, isFine) => {
    const text = when === "above" ? "customapi.alertOrderAbove" : "customapi.alertOrderBelow";
    expect(problemsOf(number({ alert: { when, warn, critical } }))).toEqual(
      isFine
        ? []
        : [{ text, values: { warn, critical }, controls: ["customapi.warn", "customapi.critical"] }],
    );
  });

  it("refuses a factor of 0, but not a negative one", () => {
    const format = { type: "plain", unit: "", factor: 0, decimals: null } as const;
    expect(problemsOf(number({ format }))).toEqual([
      { text: "customapi.factorZero", values: {}, controls: ["customapi.factor"] },
    ]);
    expect(problemsOf(number({ format: { ...format, factor: -1 } }))).toEqual([]);
    expect(problemsOf(number({ format: formatOf("bytes") }))).toEqual([]);
  });

  it("tells all problems of a number, in the order of the controls", () => {
    const format = { type: "plain", unit: "", factor: 0, decimals: null } as const;
    const alert = { when: "above", warn: 9, critical: 1 } as const;
    expect(textsOf({ ...REVERSED_BAR, format, alert })).toEqual([
      "customapi.factorZero",
      "customapi.barRange",
      "customapi.alertOrderAbove",
    ]);
  });

  it("refuses a status that can never be good", () => {
    for (const good of ["", "  "]) {
      expect(problemsOf({ kind: "status", good })).toEqual([
        { text: "customapi.goodMissing", values: {}, controls: ["customapi.goodText"] },
      ]);
    }
    expect(problemsOf({ kind: "status", good: "online" })).toEqual([]);
  });

  it("has nothing to say about the other displays", () => {
    const others: Display[] = [
      { kind: "text" },
      { kind: "count" },
      { kind: "boolean", meaning: "bad" },
      { kind: "time", show: "date" },
    ];
    for (const display of others) expect(problemsOf(display)).toEqual([]);
  });
});

describe("firstProblem", () => {
  it("finds the value on whichever card it is", () => {
    const [problem] = problemsOf(REVERSED_BAR);
    expect(firstProblem(draft(values(FINE), values(FINE, REVERSED_BAR)))).toEqual({
      card: 1,
      path: pathOf("v1"),
      problem,
    });
    expect(firstProblem(draft(list(REVERSED_BAR)))).toEqual({ card: 0, path: null, problem });
  });

  it("finds nothing when all is well", () => {
    expect(firstProblem(NEW_DRAFT)).toBeNull();
    expect(firstProblem(draft(values(FINE), list(FINE), list(null)))).toBeNull();
  });
});

describe("limitUnit", () => {
  it.each<[NumberFormat, string]>([
    [PLAIN_FIGURE.format, ""],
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
