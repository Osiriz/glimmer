/** Which options of a value contradict each other. The card copes with all of them, but it would show nonsense. */

import type { MessageKey } from "../../../shared/i18n/messages";
import { BAR_MAX, BAR_MIN } from "../body";
import type { Alert, Display, NumberFormat, Path } from "../model";
import type { Draft } from "./draft";
import type { NumberDisplay } from "./presentations";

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
 * @returns the problem, null when there is none
 */
function rangeProblem(display: NumberDisplay): Problem | null {
  const { show, min, max } = display;
  if (show === "bar") {
    // An empty field counts as well: "empty at 150" alone leaves nothing up to 100.
    const from = min ?? BAR_MIN;
    const to = max ?? BAR_MAX;
    const controls = ["customapi.barEmpty", "customapi.barFull"] as const;
    return from < to ? null : { text: "customapi.barRange", values: { from, to }, controls };
  }
  // The other end of an axis follows the values, so only two typed ends can contradict each other.
  if (show === "figure" || min === null || max === null || min < max) return null;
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
 * The options of a display that contradict each other.
 * @param display the display
 * @returns the problems, in the order of the controls
 */
export function problemsOf(display: Display): Problem[] {
  if (display.kind === "status") {
    // An empty text of the answer is shown as unknown, so the dot could never be green.
    return display.good.trim() === ""
      ? [{ text: "customapi.goodMissing", values: {}, controls: ["customapi.goodText"] }]
      : [];
  }
  if (display.kind !== "number") return [];
  const { format, alert } = display;
  const factor: Problem | null =
    format.type === "plain" && format.factor === 0
      ? { text: "customapi.factorZero", values: {}, controls: ["customapi.factor"] }
      : null;
  return [factor, rangeProblem(display), alertProblem(alert)].filter((problem) => problem !== null);
}

/**
 * The first value of a draft whose options contradict each other.
 * @param draft the draft
 * @returns the place of its card, its path (null for the value of a list) and the problem; null when all is well
 */
export function firstProblem(
  draft: Draft,
): { readonly card: number; readonly path: Path | null; readonly problem: Problem } | null {
  for (const [card, setup] of draft.cards.entries()) {
    const values: readonly { path: Path | null; display: Display }[] =
      setup.type === "values"
        ? setup.fields
        : setup.value === null
          ? []
          : [{ path: null, display: setup.value.display }];
    for (const { path, display } of values) {
      const [problem] = problemsOf(display);
      if (problem) return { card, path, problem };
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
