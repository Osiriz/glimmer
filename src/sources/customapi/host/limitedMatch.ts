/**
 * Runs the expressions of the user with a time limit. Some expressions take practically forever on certain texts, and
 * the text comes from the API: without a limit, a new answer could stop the whole app or server.
 */

import { createContext, Script } from "node:vm";
import { isDataObject } from "../answer";
import type { DataValue } from "../answer";
import { scalarText } from "../paths";
import { expressionOf } from "../pattern";
import type { MatchRunner } from "../pattern";

/** The longest time an expression may take for a text. */
const MATCH_TIMEOUT_MS = 100;

/** The longest time all expressions of one card may take together: a long list runs them very often. */
const TOTAL_TIMEOUT_MS = 500;

/** The code is fixed; the expression and the text are only its data. */
const SCRIPT = new Script("expression.exec(text)");

/** Runs one expression on every text. */
const ALL_SCRIPT = new Script("for (const text of texts) expression.exec(text)");

/**
 * Every text an expression could be run on: all values and all names of a sample.
 * @param data the sample
 * @returns the texts, each once
 */
function textsOf(data: DataValue): string[] {
  const texts = new Set<string>();
  const collect = (value: DataValue): void => {
    if (Array.isArray(value)) value.forEach(collect);
    else if (isDataObject(value)) {
      for (const [name, each] of Object.entries(value)) {
        texts.add(name);
        collect(each);
      }
    } else texts.add(scalarText(value) ?? "");
  };
  collect(data);
  return [...texts];
}

/**
 * Find the expressions the editor must not run, because it has no time limit. Each is tried on the whole sample: the
 * user can point a value to another place, or change the conditions of a list, without a new sample.
 * @param patterns the expressions
 * @param data the sample as the editor gets it
 * @returns those that take too long, and those there was no time left to try
 */
export function slowPatterns(patterns: readonly string[], data: DataValue): string[] {
  const expressions = new Map(patterns.map((pattern) => [pattern, expressionOf(pattern)]));
  const world: { expression: RegExp | null; texts: string[] } = { expression: null, texts: textsOf(data) };
  const context = createContext(world);
  let spent = 0;
  return [...expressions].flatMap(([pattern, expression]) => {
    if (expression === null) return [];
    if (spent >= TOTAL_TIMEOUT_MS) return [pattern];
    world.expression = expression;
    const started = performance.now();
    try {
      ALL_SCRIPT.runInContext(context, { timeout: MATCH_TIMEOUT_MS });
      return [];
    } catch {
      return [pattern];
    } finally {
      spent += performance.now() - started;
    }
  });
}

/**
 * Make a runner for the values of one card. An expression that took too long finds nothing and is not run again by it,
 * so that a long list does not wait for every entry; once all together took too long, the others find nothing either.
 * @returns the runner
 */
export function limitedMatch(): MatchRunner {
  const slow = new Set<string>();
  const world: { expression: RegExp | null; text: string } = { expression: null, text: "" };
  let context: ReturnType<typeof createContext> | null = null;
  let spent = 0;
  return (expression, text) => {
    if (spent >= TOTAL_TIMEOUT_MS || slow.has(expression.source)) return null;
    // Only made when there is an expression at all.
    context ??= createContext(world);
    world.expression = expression;
    world.text = text;
    const started = performance.now();
    try {
      return SCRIPT.runInContext(context, { timeout: MATCH_TIMEOUT_MS }) as ReturnType<MatchRunner>;
    } catch {
      slow.add(expression.source);
      return null;
    } finally {
      spent += performance.now() - started;
    }
  };
}
