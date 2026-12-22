import { describe, expect, it } from "vitest";
import { formatBudget, formatTokens, formatUsd, modelDisplayName, monthLabel, weekdayLabel } from "./format";

describe("formatUsd", () => {
  it.each([
    [0, "$0.00"],
    [0.01, "$0.01"],
    [14.82, "$14.82"],
    [999.99, "$999.99"],
    [1234.5, "$1,235"],
    [99_999.4, "$99,999"],
    [123_456, "$123K"],
  ])("writes %d compactly", (usd, text) => {
    expect(formatUsd(usd)).toBe(text);
  });

  it("names an amount below one cent instead of showing zero", () => {
    expect(formatUsd(0.004)).toBe("<$0.01");
    expect(formatUsd(0.005)).toBe("$0.01");
  });

  it("does not round up into a longer text than the next range writes", () => {
    expect(formatUsd(999.999)).toBe("$1,000");
  });
});

describe("formatBudget", () => {
  it("drops the cents of a whole amount and keeps them otherwise", () => {
    expect(formatBudget(25)).toBe("$25");
    expect(formatBudget(1234)).toBe("$1,234");
    expect(formatBudget(24.5)).toBe("$24.50");
  });
});

describe("formatTokens", () => {
  it.each([
    [0, "0"],
    [842, "842"],
    [9200, "9.2K"],
    [523_412, "523.4K"],
    [18_400_000, "18.4M"],
    [1_200_000_000, "1.2B"],
  ])("writes %d compactly", (tokens, text) => {
    expect(formatTokens(tokens)).toBe(text);
  });
});

describe("calendar labels", () => {
  it("names the UTC month and weekday", () => {
    expect(monthLabel(Date.UTC(2026, 11, 3))).toBe("DEC");
    expect(monthLabel(Date.UTC(2026, 0, 31, 23, 59))).toBe("JAN");
    expect(weekdayLabel(Date.UTC(2026, 11, 11))).toBe("Fr");
    expect(weekdayLabel(Date.UTC(2026, 11, 13))).toBe("Su");
  });

  it("gives nothing for a time that does not exist", () => {
    expect(monthLabel(Number.NaN)).toBe("");
    expect(weekdayLabel(Number.NaN)).toBe("");
  });
});

describe("modelDisplayName", () => {
  it.each([
    ["anthropic/claude-3.5-sonnet", "Claude 3.5 Sonnet"],
    ["openai/gpt-4o", "GPT-4o"],
    ["google/gemini-2.5-flash", "Gemini 2.5 Flash"],
    ["deepseek/deepseek-r1", "DeepSeek R1"],
    ["meta-llama/llama-3.1-70b-instruct:free", "Llama 3.1 70b Instruct"],
    ["openai/o3-mini", "O3 Mini"],
    ["a/b_c d", "B C D"],
  ])("makes %s readable", (slug, name) => {
    expect(modelDisplayName(slug)).toBe(name);
  });

  it("keeps the slug when nothing readable is left", () => {
    expect(modelDisplayName("vendor/")).toBe("vendor/");
    expect(modelDisplayName("/")).toBe("/");
    expect(modelDisplayName(":free")).toBe(":free");
  });

  it("cuts a very long name", () => {
    expect(modelDisplayName(`v/${"word-".repeat(40)}`).length).toBeLessThanOrEqual(48);
    expect(modelDisplayName("x".repeat(100)).length).toBeLessThanOrEqual(48);
    expect(modelDisplayName(`${"/".repeat(1)}${"-".repeat(100)}`).length).toBeLessThanOrEqual(48);
  });
});

describe("boundaries of the formats", () => {
  it("writes exactly 100,000 dollars in thousands, like every larger amount", () => {
    expect(formatUsd(99_999.6)).toBe("$100,000");
    expect(formatUsd(100_000)).toBe("$100K");
    expect(formatUsd(100_400)).toBe("$100K");
  });

  it("joins only a number that starts with a digit to GPT by a hyphen", () => {
    expect(modelDisplayName("openai/gpt-4o")).toBe("GPT-4o");
    expect(modelDisplayName("openai/gpt-o3")).toBe("GPT O3");
    expect(modelDisplayName("openai/gpt-oss-120b")).toBe("GPT Oss 120b");
  });
});
