/**
 * Runs the expressions of the user with a time limit. Some expressions take practically forever on certain texts, and
 * the text comes from the API: without a limit, a new answer could stop the whole app or server.
 */

import { createContext, Script } from "node:vm";
import type { MatchRunner } from "../pattern";

/** The longest time an expression may take for a text. */
const MATCH_TIMEOUT_MS = 100;

/** The longest time all expressions of one card may take together: a long list runs them very often. */
const TOTAL_TIMEOUT_MS = 500;

/** The code is fixed; the expression and the text are only its data. */
const SCRIPT = new Script("expression.exec(text)");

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
