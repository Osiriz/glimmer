import { describe, expect, it } from "vitest";
import { extracted } from "../pattern";
import { limitedMatch, slowPatterns } from "./limitedMatch";

/** Takes practically forever on this text. */
const SLOW = "^(a+)+$";
const HOSTILE = `${"a".repeat(60)}!`;

describe("limitedMatch", () => {
  it("finds what the expression describes, text after text", () => {
    const match = limitedMatch();
    expect(extracted("Phase Rinse, 12 min", "(\\w+), (\\d+)", match)).toBe("Rinse 12");
    expect(extracted("b 7", "\\d", match)).toBe("7");
    expect(extracted("b", "\\d", match)).toBe("");
  });

  it("gives up an expression that takes too long, and only that one", () => {
    const match = limitedMatch();
    expect(extracted(HOSTILE, SLOW, match)).toBe("");
    // Not run again for the other entries of a list, not even for a text it is quick with.
    expect(extracted("aaa", SLOW, match)).toBe("");
    expect(extracted("a 7", "\\d", match)).toBe("7");
    // The next card tries it again.
    expect(extracted("aaa", SLOW, limitedMatch())).toBe("aaa");
  });

  it("runs no expression any more once they took too long together", () => {
    const match = limitedMatch();
    // One more than the total limit needs: a time limit can fire a little early.
    for (let at = 0; at < 6; at += 1) expect(extracted(HOSTILE, `${SLOW}|x{${at}}y`, match)).toBe("");
    expect(extracted("a 7", "\\d", match)).toBe("");
    expect(extracted("a 7", "\\d", limitedMatch())).toBe("7");
  });
});

describe("slowPatterns", () => {
  it("tries every value and every name of the sample", () => {
    expect(slowPatterns([SLOW, "a", "("], { a: [1, null, true, "b"] })).toEqual([]);
    expect(slowPatterns([SLOW, "a"], { a: [{ b: HOSTILE }] })).toEqual([SLOW]);
    expect(slowPatterns(["a", SLOW], { [HOSTILE]: 1 })).toEqual([SLOW]);
  });

  it("counts what there was no time for as too slow", () => {
    // One more than the total limit needs, as above.
    const slow = Array.from({ length: 6 }, (_, at) => `${SLOW}|x{${at}}y`);
    expect(slowPatterns([...slow, "a", "("], HOSTILE)).toEqual([...slow, "a"]);
  });
});
