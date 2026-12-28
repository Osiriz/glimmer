/**
 * Which options of a value contradict each other, and what else there is to say about them. The card copes with all of
 * them, but it would show nonsense.
 */

import { PLACEHOLDER } from "../../../sourcekit/format";
import type { MessageKey } from "../../../shared/i18n/messages";
import type { DataValue } from "../answer";
import { beyondEnds, lineOf } from "../body";
import { BAR_MAX, BAR_MIN, NUMBER_LOOKS } from "../constants";
import type { Alert, Display, NumberDisplay, ValueDisplay } from "../model";
import { scalarText } from "../paths";
import { expressionOf, extracted } from "../pattern";
import type { MatchRunner } from "../pattern";
import { columnKey, fieldKey } from "./draft";
import type { Draft } from "./draft";
import { mixedUnits, patternOf, thousandsIn } from "./presentations";
import type { TextColor } from "./presentations";

/** Options that do not go together. */
export interface Problem {
  readonly text: MessageKey;
  /** The numbers the text names. */
  readonly values: Readonly<Record<string, string | number>>;
  /** The labels of the controls that have to change. */
  readonly controls: readonly MessageKey[];
}

/**
 * Whether the ends of a bar or an axis are the wrong way round.
 * @param display the display
 * @param inList whether the ends of a bar follow the values of a list
 * @returns the problem, null when there is none
 */
function rangeProblem(display: NumberDisplay, inList: boolean): Problem | null {
  const { show, min, max } = display;
  const { filled, overTime } = NUMBER_LOOKS[show];
  if (filled && (!inList || (min !== null && max !== null))) {
    // An empty field counts as well: "empty at 150" alone leaves nothing up to 100.
    const from = min ?? BAR_MIN;
    const to = max ?? BAR_MAX;
    const controls = ["customapi.barEmpty", "customapi.barFull"] as const;
    return from < to ? null : { text: "customapi.barRange", values: { from, to }, controls };
  }
  // The other end follows the values, so only two typed ends can contradict each other.
  if (!overTime || min === null || max === null || min < max) return null;
  const controls = ["customapi.axisFrom", "customapi.axisTo"] as const;
  return { text: "customapi.axisRange", values: { from: min, to: max }, controls };
}

/**
 * Whether the critical limit is reached before the warning, which would then never be seen.
 * @param alert the limits
 * @returns the problem, null when there is none
 */
function alertProblem(alert: Alert): Problem | null {
  const { when, warn, critical } = alert;
  if (warn === null || critical === null) return null;
  if (when === "above" ? warn < critical : warn > critical) return null;
  return {
    text: when === "above" ? "customapi.alertOrderAbove" : "customapi.alertOrderBelow",
    values: { warn, critical },
    controls: ["customapi.warn", "customapi.critical"],
  };
}

/**
 * Whether the expression of a text is not valid.
 * @param display the display
 * @returns the problem, null when there is none
 */
function patternProblem(display: ValueDisplay): Problem | null {
  const { pattern } = patternOf(display);
  if (pattern === undefined || expressionOf(pattern) !== null) return null;
  return { text: "customapi.patternInvalid", values: {}, controls: ["customapi.pattern"] };
}

/**
 * Whether the texts with a colour make no sense: there is none, or one is there twice, so its second colour is never used.
 * @param colors the texts and their colours
 * @returns the problem, null when there is none
 */
function colorsProblem(colors: readonly TextColor[]): Problem | null {
  const texts = colors.map(({ text }) => lineOf(text)).filter((text) => text !== PLACEHOLDER);
  const controls: MessageKey[] = ["customapi.colorText"];
  if (texts.length === 0) return { text: "customapi.colorsMissing", values: {}, controls };
  const twice = texts.find((text, at) =>
    texts.slice(0, at).some((each) => each.toLowerCase() === text.toLowerCase()),
  );
  return twice === undefined ? null : { text: "customapi.colorsTwice", values: { text: twice }, controls };
}

/**
 * Whether the expression of a text finds nothing in any of its values.
 * @param values the value of the sample, or those of the entries of a list
 * @param display how they are shown
 * @param match runs the expression
 * @returns true when it does not; false without a text to search
 */
export function findsNothing(
  values: readonly (DataValue | undefined)[],
  display: ValueDisplay,
  match: MatchRunner,
): boolean {
  const { pattern } = patternOf(display);
  const texts = values.map((value) => scalarText(value) ?? "").filter((text) => text.trim() !== "");
  return texts.length > 0 && texts.every((text) => extracted(text, pattern, match).trim() === "");
}

/**
 * The options of a value that contradict each other.
 * @param display the display; that of a list has none itself, only its parts
 * @param inList whether the value is part of a list
 * @returns the problems, in the order of the controls
 */
export function problemsOf(display: Display, inList = false): Problem[] {
  if (display.kind === "colors") {
    return [patternProblem(display), colorsProblem(display.colors)].filter((problem) => problem !== null);
  }
  if (display.kind === "text" || display.kind === "status") {
    // An empty text of the answer is shown as unknown, so the dot could never be green.
    const goodMissing: Problem | null =
      display.kind === "status" && display.good.trim() === ""
        ? { text: "customapi.goodMissing", values: {}, controls: ["customapi.goodText"] }
        : null;
    return [patternProblem(display), goodMissing].filter((problem) => problem !== null);
  }
  if (display.kind !== "number") return [];
  const { format, alert } = display;
  const factor: Problem | null =
    format.type === "plain" && format.factor === 0
      ? { text: "customapi.factorZero", values: {}, controls: ["customapi.factor"] }
      : null;
  return [factor, rangeProblem(display, inList), alertProblem(alert)].filter((problem) => problem !== null);
}

/** Why a bar, the bars of a list or a graph show nothing, by the end the values are beyond. */
const BEYOND_TEXTS = {
  bar: { low: "customapi.barStaysEmpty", high: "customapi.barStaysFull" },
  bars: { low: "customapi.barsStayEmpty", high: "customapi.barsStayFull" },
  graph: { low: "customapi.graphStaysLow", high: "customapi.graphStaysHigh" },
} as const;

/** Whether an expression is run on this sample: it is not when it takes too long, or was not tried on it by the host. */
export type PatternState = "fine" | "slow" | "untried";

/** Runs the expressions of the editor. */
export interface PatternRunner {
  readonly match: MatchRunner;
  /** Whether an expression is run, and why not. */
  readonly stateOf: (pattern: string | undefined) => PatternState;
}

/** What the hint about a value depends on. */
export interface HintSource {
  /** The display, undefined when there is none. */
  readonly display: ValueDisplay | undefined;
  /** The value of the sample, or those of the entries of a list. */
  readonly values: readonly (DataValue | undefined)[];
  /** Whether the value is part of a list. */
  readonly inList: boolean;
  /** The values a calculated number is made of; the same as `values` for any other. */
  readonly entries: readonly (DataValue | undefined)[];
  /** Whether the limits were typed for a format with another unit. */
  readonly hasOldLimits: boolean;
  /** Whether a field has a number that cannot be used. */
  readonly isUnusable: boolean;
  /** The numbers that were typed since the controls were drawn. */
  readonly typed: readonly string[];
  /** Runs the expressions, and knows those that take too long. */
  readonly patterns: PatternRunner;
}

/** A hint about a value. */
export interface Hint {
  readonly text: MessageKey;
  readonly values: Readonly<Record<string, string | number>>;
  /** Whether something has to change. */
  readonly isWrong: boolean;
}

/**
 * The one thing to say about a value, the most important first: that a number cannot be used, which options contradict
 * each other, how a number was read that can be meant in another way, that an expression finds nothing, that the limits
 * were typed for another format, that the entries have different units, or why a bar or a graph does not move.
 * @param source what it depends on
 * @returns the hint, null when there is nothing to say
 */
export function hintOf(source: HintSource): Hint | null {
  const { display, values, inList, entries, hasOldLimits, isUnusable, typed, patterns } = source;
  if (isUnusable) return { text: "customapi.numberInvalid", values: {}, isWrong: true };
  const [problem] = display === undefined ? [] : problemsOf(display, inList);
  if (problem) return { text: problem.text, values: problem.values, isWrong: true };
  const unclear = typed.map(thousandsIn).find((each) => each !== null);
  if (unclear) return { text: "customapi.numberRead", values: { ...unclear }, isWrong: false };
  const state = display === undefined ? "fine" : patterns.stateOf(patternOf(display).pattern);
  if (state === "slow") return { text: "customapi.patternSlow", values: {}, isWrong: true };
  if (state === "untried") return { text: "customapi.patternUntried", values: {}, isWrong: false };
  if (display !== undefined && findsNothing(values, display, patterns.match)) {
    return { text: "customapi.patternMissed", values: {}, isWrong: false };
  }
  if (hasOldLimits) return { text: "customapi.limitsKept", values: {}, isWrong: false };
  if (display?.kind !== "number") return null;
  const units = mixedUnits(entries);
  if (units.length > 0) {
    return { text: "customapi.mixedUnits", values: { units: units.join(", ") }, isWrong: false };
  }
  const beyond = beyondEnds(values, display, inList);
  if (beyond === null) return null;
  const look =
    display.show === "graph" || display.show === "area" ? "graph" : values.length > 1 ? "bars" : "bar";
  return { text: BEYOND_TEXTS[look][beyond.end], values: { limit: beyond.limit }, isWrong: false };
}

/**
 * The first value of a draft whose options contradict each other.
 * @param draft the draft
 * @returns the place of its card, the keys of what has to be open to see it and the problem; null when all is well
 */
export function firstProblem(
  draft: Draft,
): { readonly card: number; readonly open: readonly string[]; readonly problem: Problem } | null {
  for (const [card, { fields }] of draft.cards.entries()) {
    for (const [index, { display }] of fields.entries()) {
      const key = fieldKey(fields, index);
      const [own] = problemsOf(display);
      if (own) return { card, open: [key], problem: own };
      if (display.kind !== "entries") continue;
      // What the picked look does not use cannot be seen, and does no harm.
      if (display.show === "single") {
        const [problem] = problemsOf(display.number, true);
        if (problem) return { card, open: [key], problem };
        continue;
      }
      const [naming] = problemsOf(display.name.display, true);
      if (naming) return { card, open: [key], problem: naming };
      for (const column of display.columns) {
        const [problem] = problemsOf(column.display, true);
        if (problem) return { card, open: [key, columnKey(key, column)], problem };
      }
    }
  }
  return null;
}
