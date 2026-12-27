/** Which options of a value contradict each other. The card copes with all of them, but it would show nonsense. */

import type { MessageKey } from "../../../shared/i18n/messages";
import type { DataValue } from "../answer";
import { BAR_MAX, BAR_MIN } from "../model";
import type { Alert, Display, NumberDisplay, NumberFormat, ValueDisplay } from "../model";
import { scaled } from "../numbers";
import { scalarText } from "../paths";
import { expressionOf, extracted, plainMatch } from "../pattern";
import type { Draft } from "./draft";
import { columnKey, fieldKey } from "./listSetup";
import { patternOf } from "./presentations";

/** Options that do not go together. */
export interface Problem {
  readonly text: MessageKey;
  /** The numbers the text names. */
  readonly values: Readonly<Record<string, number>>;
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
  if (show === "bar" && (!inList || (min !== null && max !== null))) {
    // An empty field counts as well: "empty at 150" alone leaves nothing up to 100.
    const from = min ?? BAR_MIN;
    const to = max ?? BAR_MAX;
    const controls = ["customapi.barEmpty", "customapi.barFull"] as const;
    return from < to ? null : { text: "customapi.barRange", values: { from, to }, controls };
  }
  // The other end follows the values, so only two typed ends can contradict each other.
  if (show !== "graph" || min === null || max === null || min < max) return null;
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
 * Whether the expression of a text finds nothing in any of its values.
 * @param values the value of the sample, or those of the entries of a list
 * @param display how they are shown
 * @returns true when it does not; false without a text to search
 */
export function findsNothing(values: readonly (DataValue | undefined)[], display: ValueDisplay): boolean {
  const { pattern } = patternOf(display);
  const texts = values.map((value) => scalarText(value) ?? "").filter((text) => text.trim() !== "");
  return texts.length > 0 && texts.every((text) => extracted(text, pattern, plainMatch).trim() === "");
}

/**
 * The options of a value that contradict each other.
 * @param display the display; that of a list has none itself, only its parts
 * @param inList whether the value is part of a list
 * @returns the problems, in the order of the controls
 */
export function problemsOf(display: Display, inList = false): Problem[] {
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

/**
 * The unit in which the limits of a number are typed, when the number itself does not tell it.
 * @param format how the number is written
 * @returns the unit; empty for a plain number, whose limits are in its own unit
 */
export function limitUnit(format: NumberFormat): string {
  if (format.type === "plain") return "";
  if (format.type === "duration") return "s";
  return format.perSecond ? `${format.unit}/s` : format.unit;
}

/**
 * Whether a number has limits that can be seen: those of a warning, and the ends of its bar or axis.
 * @param display the display
 * @returns true when at least one is typed
 */
function hasLimits(display: NumberDisplay): boolean {
  const { show, min, max, alert } = display;
  const ends = show === "figure" ? [] : [min, max];
  return [alert.warn, alert.critical, ...ends].some((limit) => limit !== null);
}

/**
 * Remember that the limits of a number were typed for another format: they keep their numbers when it is changed.
 * @param display the display before the change
 * @param next the new format
 * @param typedFor the formats the limits were typed for, by value; only of those that count in another unit now
 * @param key tells the values apart
 */
export function noteLimits(
  display: NumberDisplay,
  next: NumberFormat,
  typedFor: Map<string, NumberFormat>,
  key: string,
): void {
  const from = typedFor.get(key) ?? display.format;
  const isSame = limitUnit(from) === limitUnit(next) && scaled(1, from) === scaled(1, next);
  if (isSame || !hasLimits(display)) typedFor.delete(key);
  else typedFor.set(key, from);
}
