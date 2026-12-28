import { describe, expect, it, vi } from "vitest";
import { PLAIN_FIGURE } from "../constants";
import type { Alert, Display, EntriesDisplay, NumberDisplay, ValueDisplay } from "../model";
import { entriesDisplay, pathOf } from "../testData";
import { plainMatch } from "../pattern";
import type { PatternRunner } from "./checks";
import { findsNothing, firstProblem, hintOf, problemsOf } from "./checks";
import { NEW_DRAFT } from "./draft";
import type { CardDraft, Draft } from "./draft";
import { formatOf } from "./presentations";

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
 * A list with an attribute.
 * @param display how the attribute is shown
 * @param changes more about the list
 * @returns the display of the list
 */
function list(display: ValueDisplay, changes: Partial<EntriesDisplay> = {}): EntriesDisplay {
  return entriesDisplay({ columns: [{ label: "", path: pathOf("load"), display }], ...changes });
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
      expect(problemsOf(number({ show: "history", min, max }))).toEqual([]);
    }
  });

  it("lets one end of a bar in a list follow the values", () => {
    for (const [min, max, isFine] of [
      [150, null, true],
      [null, -5, true],
      [0, 100, true],
      [100, 50, false],
    ] as const) {
      expect(problemsOf(number({ show: "bar", min, max }), true)).toHaveLength(isFine ? 0 : 1);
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

  it("refuses an expression that is not valid", () => {
    const wrong = { text: "customapi.patternInvalid", values: {}, controls: ["customapi.pattern"] };
    expect(problemsOf({ kind: "text", pattern: "(" })).toEqual([wrong]);
    expect(problemsOf({ kind: "status", good: "ok", pattern: "(" })).toEqual([wrong]);
    expect(textsOf({ kind: "status", good: "", pattern: "(" })).toEqual([
      wrong.text,
      "customapi.goodMissing",
    ]);
    expect(problemsOf({ kind: "text", pattern: "(a)" })).toEqual([]);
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

describe("findsNothing", () => {
  const DIGITS: ValueDisplay = { kind: "text", pattern: "\\d" };

  it("tells when no value has a match", () => {
    expect(findsNothing(["a", "b"], DIGITS, plainMatch)).toBe(true);
    expect(findsNothing(["a", "b1"], DIGITS, plainMatch)).toBe(false);
    expect(findsNothing([12], DIGITS, plainMatch)).toBe(false);
    expect(findsNothing(["a b"], { kind: "text", pattern: "\\s" }, plainMatch)).toBe(true);
  });

  it("says nothing without a text or an expression", () => {
    expect(findsNothing([], DIGITS, plainMatch)).toBe(false);
    expect(findsNothing([null, undefined, " "], DIGITS, plainMatch)).toBe(false);
    expect(findsNothing(["a"], { kind: "text" }, plainMatch)).toBe(false);
  });
});

describe("firstProblem", () => {
  it("finds the name of the entries when it is shown", () => {
    const display: ValueDisplay = { kind: "text", pattern: "(" };
    const [problem] = problemsOf(display);
    const named = list(FINE, { name: { path: pathOf("name"), display } });
    const open = [JSON.stringify(pathOf("v0"))];
    expect(firstProblem(draft(values(named)))).toEqual({ card: 0, open, problem });
    expect(firstProblem(draft(values({ ...named, show: "single" })))).toBeNull();
  });

  it("finds the value on whichever card it is", () => {
    const [problem] = problemsOf(REVERSED_BAR);
    expect(firstProblem(draft(values(FINE), values(FINE, REVERSED_BAR)))).toEqual({
      card: 1,
      open: [JSON.stringify(pathOf("v1"))],
      problem,
    });
  });

  it("finds what a list shows, not what its look leaves out", () => {
    const [problem] = problemsOf(REVERSED_BAR);
    const key = JSON.stringify(pathOf("v0"));
    expect(firstProblem(draft(values(list(REVERSED_BAR))))).toEqual({
      card: 0,
      open: [key, `${key} ${JSON.stringify(pathOf("load"))}`],
      problem,
    });
    const one = list(REVERSED_BAR, { show: "single" });
    expect(firstProblem(draft(values(one)))).toBeNull();
    expect(firstProblem(draft(values({ ...one, number: REVERSED_BAR })))).toEqual({
      card: 0,
      open: [key],
      problem,
    });
    expect(firstProblem(draft(values(list(FINE, { number: REVERSED_BAR }))))).toBeNull();
  });

  it("lets one end of a bar follow the values everywhere in a list, but not beside one", () => {
    const from150 = number({ show: "bar", min: 150, max: null });
    expect(firstProblem(draft(values(from150)))).not.toBeNull();
    for (const shown of [
      list(from150),
      list(FINE, { name: { path: pathOf("name"), display: from150 } }),
      list(FINE, { show: "single", number: from150 }),
    ]) {
      expect(firstProblem(draft(values(shown)))).toBeNull();
    }
  });

  it("finds nothing when all is well", () => {
    expect(firstProblem(NEW_DRAFT)).toBeNull();
    expect(firstProblem(draft(values(FINE), values(list(FINE), entriesDisplay())))).toBeNull();
  });
});

/**
 * The hint about a value for which nothing else is to say.
 * @param changes what it depends on
 * @returns the hint
 */
function hint(changes: Partial<Parameters<typeof hintOf>[0]>): ReturnType<typeof hintOf> {
  const read = changes.values ?? [50];
  return hintOf({
    display: PLAIN_FIGURE,
    values: read,
    inList: false,
    entries: read,
    hasOldLimits: false,
    isUnusable: false,
    typed: [],
    patterns: { match: plainMatch, stateOf: () => "fine" },
    ...changes,
  });
}

describe("hintOf", () => {
  const PATTERN: ValueDisplay = { kind: "text", pattern: "x(\\d)" };

  it("says nothing when all is well, and without a display", () => {
    expect(hint({})).toBeNull();
    expect(hint({ display: undefined })).toBeNull();
    expect(hint({ display: { kind: "text" }, values: ["1 GB", "2 MB"] })).toBeNull();
  });

  it("does not run an expression that takes too long or was not tried", () => {
    const match = vi.fn(() => null);
    const patterns: PatternRunner = {
      match,
      stateOf: (pattern) => (pattern === "x(\\d)" ? "slow" : pattern === "y" ? "untried" : "fine"),
    };
    expect(hint({ display: PATTERN, values: ["x"], patterns })).toMatchObject({
      text: "customapi.patternSlow",
      isWrong: true,
    });
    expect(hint({ display: { kind: "text", pattern: "y" }, values: ["x"], patterns })).toMatchObject({
      text: "customapi.patternUntried",
      isWrong: false,
    });
    expect(match).not.toHaveBeenCalled();
  });

  it("tells the most important first", () => {
    const wrong = number({ show: "bar", min: 80, max: 20 });
    const units = ["900 MB", "2 GB"];
    const all = { display: wrong, values: units, hasOldLimits: true, isUnusable: true, typed: ["1.000"] };
    expect(hint(all)).toMatchObject({ text: "customapi.numberInvalid", isWrong: true });
    expect(hint({ ...all, isUnusable: false })).toMatchObject({
      text: "customapi.barRange",
      values: { from: 80, to: 20 },
      isWrong: true,
    });
    const right = { ...all, isUnusable: false, display: number({ show: "bar", max: 1 }) };
    expect(hint(right)).toEqual({
      text: "customapi.numberRead",
      values: { read: 1, thousands: 1000 },
      isWrong: false,
    });
    expect(hint({ ...right, typed: ["5", "2.000"] })).toMatchObject({ values: { read: 2, thousands: 2000 } });
    expect(hint({ ...right, typed: ["5"] })).toMatchObject({ text: "customapi.limitsKept", isWrong: false });
    expect(hint({ ...right, typed: [], hasOldLimits: false })).toMatchObject({
      text: "customapi.mixedUnits",
      values: { units: "MB, GB" },
      isWrong: false,
    });
    expect(hint({ display: PATTERN, values: ["y"], hasOldLimits: true })).toMatchObject({
      text: "customapi.patternMissed",
      isWrong: false,
    });
  });

  it("tells why a bar, the bars of a list or a graph do not move", () => {
    const bar = number({ show: "bar", min: 10, max: 20 });
    expect(hint({ display: bar, values: [5] })).toEqual({
      text: "customapi.barStaysEmpty",
      values: { limit: 10 },
      isWrong: false,
    });
    expect(hint({ display: bar, values: [50] })).toMatchObject({
      text: "customapi.barStaysFull",
      values: { limit: 20 },
    });
    expect(hint({ display: bar, values: [50, 60], inList: true })?.text).toBe("customapi.barsStayFull");
    expect(hint({ display: bar, values: [1, 2], inList: true })?.text).toBe("customapi.barsStayEmpty");
    const graph = number({ show: "graph", min: 10, max: 20 });
    expect(hint({ display: number({ show: "history", min: 10 }), values: [5] })?.text).toBe(
      "customapi.barStaysEmpty",
    );
    expect(hint({ display: graph, values: [5] })?.text).toBe("customapi.graphStaysLow");
    expect(hint({ display: { ...graph, show: "area" }, values: [5] })?.text).toBe("customapi.graphStaysLow");
    expect(hint({ display: { ...bar, show: "segments" }, values: [5] })?.text).toBe(
      "customapi.barStaysEmpty",
    );
    expect(hint({ display: graph, values: [50] })?.text).toBe("customapi.graphStaysHigh");
  });

  it("goes by the values a number is calculated from when it looks at the units", () => {
    expect(hint({ values: [2], entries: ["900 MB", "2 GB"] })?.text).toBe("customapi.mixedUnits");
  });
});

/**
 * Texts that are all red.
 * @param texts the texts
 * @returns the display
 */
const colorsOf = (...texts: string[]): ValueDisplay => ({
  kind: "colors",
  colors: texts.map((text) => ({ text, color: "red" })),
  other: "gray",
});

describe("the colours of a text", () => {
  const controls = ["customapi.colorText"];

  it("needs a text", () => {
    const missing = [{ text: "customapi.colorsMissing", values: {}, controls }];
    expect([problemsOf(colorsOf()), problemsOf(colorsOf("", " "))]).toEqual([missing, missing]);
    expect(problemsOf(colorsOf("", "high", "low"))).toEqual([]);
  });

  it("refuses a text that is there twice, and an expression that is not valid", () => {
    expect(problemsOf(colorsOf("high", " HIGH"))).toEqual([
      { text: "customapi.colorsTwice", values: { text: "HIGH" }, controls },
    ]);
    const wrong = { ...colorsOf("high"), pattern: "(" } as ValueDisplay;
    expect(problemsOf(wrong)).toMatchObject([{ text: "customapi.patternInvalid" }]);
  });
});
