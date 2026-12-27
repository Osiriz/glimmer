import { describe, expect, it } from "vitest";
import { expressionOf, extracted, PATTERN_TEXT_MAX_LENGTH, plainMatch } from "./pattern";

const part = (text: string, pattern?: string): string => extracted(text, pattern, plainMatch);

describe("extracted", () => {
  it.each([
    ["the whole text without an expression", "a 1", undefined, "a 1"],
    ["the whole text with an empty one", "a 1", "", "a 1"],
    ["the first match without groups", "a 12, b 34", "\\d+", "12"],
    ["the group and not what is around it", "Phase Rinse, 12 min", "Phase (\\w+)", "Rinse"],
    ["all groups", "Phase Rinse, 12 min", "(\\w+), (\\d+)", "Rinse 12"],
    ["only the groups that were found", "b=2", "a=(\\d)|b=(\\d)", "2"],
    ["no empty groups", "x1", "(y*)x(\\d)", "1"],
    ["nothing without a match", "a", "\\d", ""],
    ["nothing with an expression that is not valid", "a", "(", ""],
    ["letters by their kind", "12 Küche", "\\p{L}+", "Küche"],
    ["something with a needless escape", "a-b", "a\\-(b)", "b"],
  ])("takes %s", (_name, text, pattern, expected) => {
    expect(part(text, pattern)).toBe(expected);
  });

  it("searches only the start of a very long text", () => {
    const before = "a".repeat(PATTERN_TEXT_MAX_LENGTH - 1);
    expect([part(`${before}1`, "\\d"), part(`${before}a1`, "\\d")]).toEqual(["1", ""]);
  });
});

describe("expressionOf", () => {
  it("tells whether an expression is valid", () => {
    expect([expressionOf("a(b)"), expressionOf("a\\-b")].map((each) => each?.source)).toEqual([
      "a(b)",
      "a\\-b",
    ]);
    for (const wrong of ["(", "[a", "*"]) expect(expressionOf(wrong)).toBeNull();
  });
});
