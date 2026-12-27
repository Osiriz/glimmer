/** Takes a part out of a text of the answer with a regular expression of the user. */

/** The most characters of a text that are searched. */
export const PATTERN_TEXT_MAX_LENGTH = 5000;

/** Runs an expression on a text. The host has one with a time limit (`host/limitedMatch.ts`). */
export type MatchRunner = (expression: RegExp, text: string) => readonly (string | undefined)[] | null;

/**
 * Run an expression without a time limit, for the editor.
 * @param expression the expression
 * @param text the text
 * @returns the match and its groups, null when there is none
 */
export const plainMatch: MatchRunner = (expression, text) => expression.exec(text);

/**
 * Read a typed expression.
 * @param pattern the expression
 * @returns the expression, null when it is not valid
 */
export function expressionOf(pattern: string): RegExp | null {
  // With "u", \p{L} and the like work; it also refuses needless escapes such as \- that many expressions have.
  for (const flags of ["u", ""]) {
    try {
      return new RegExp(pattern, flags);
    } catch {
      // Tried without the flag, else not valid.
    }
  }
  return null;
}

/**
 * Take the part out of a text that an expression describes.
 * @param text the text
 * @param pattern the expression, empty or undefined for the whole text
 * @param match runs the expression
 * @returns the groups that were found, with a space between them, or the whole match of an expression without groups;
 *   empty without a match
 */
export function extracted(text: string, pattern: string | undefined, match: MatchRunner): string {
  if (pattern === undefined || pattern === "") return text;
  const expression = expressionOf(pattern);
  const found = expression === null ? null : match(expression, text.slice(0, PATTERN_TEXT_MAX_LENGTH));
  if (found === null) return "";
  const [whole = "", ...groups] = found;
  if (groups.length === 0) return whole;
  return groups.filter((group) => group !== undefined && group !== "").join(" ");
}
