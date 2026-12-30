import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cardPalette } from "../cardPalette";
import { planCards } from "../meterPlan";

// The page script is not run in the tests (no DOM): this keeps the style sheet in step with the palette.
const styles = readFileSync(new URL("./meterCard.css", import.meta.url), "utf8");
const roundStyles = readFileSync(new URL("./round.css", import.meta.url), "utf8");
const script = readFileSync(new URL("./meterCard.ts", import.meta.url), "utf8");

describe("the style sheet of the sensor cards", () => {
  it("keeps waiting and error messages visible instead of round data", () => {
    expect(roundStyles).toContain(":root[data-round][data-message] .card");
    expect(roundStyles).toContain(":root[data-round][data-message] .round");
    expect(styles).not.toContain("data-round][data-message]");
    expect(script).toContain("setRoundMessage(true)");
    expect(script).toContain("setRoundMessage(false)");
  });

  it("writes the messages of a round display at a size that reads on a small one", () => {
    for (const part of ["title", "detail"]) {
      const rule = new RegExp(`\\[data-message\\] \\.message-${part} \\{[^}]*font-size: (\\d+)px`).exec(
        roundStyles,
      );
      expect(Number(rule?.[1]), part).toBeGreaterThanOrEqual(22);
    }
  });

  it("paints the soft two-colour gradient with the variables the palette sets", () => {
    expect(styles).toMatch(/radial-gradient\([^)]*var\(--ambient\)/);
    expect(styles).toMatch(/radial-gradient\([^)]*var\(--ambient-2\)/);
    expect(Object.keys(cardPalette({ hue: 1, hue2: 2, theme: "dark" }))).toEqual(
      expect.arrayContaining(["--ambient", "--ambient-2"]),
    );
  });

  it("colours icons and sublines with the secondary accent variants the palette sets", () => {
    expect(styles).toMatch(/color: var\(--icon-2\)/);
    expect(styles).toMatch(/color: var\(--subline-2\)/);
    expect(Object.keys(cardPalette({ hue: 1, hue2: 2, theme: "dark" }))).toEqual(
      expect.arrayContaining(["--icon-2", "--subline-2"]),
    );
  });

  it("colours the labels of the graph axis like the two lines they belong to", () => {
    expect(styles).toMatch(/\.axis--load \{\s*color: var\(--accent\)/);
    expect(styles).toMatch(/\.graph-load \{\s*stroke: var\(--accent\)/);
    expect(styles).toMatch(/\.axis--temp \{\s*color: var\(--icon-2\)/);
    expect(styles).toMatch(/\.graph-temp \{\s*stroke: var\(--icon-2\)/);
  });

  it("gives the graph priority: the thread strip and the GPU and RAM tiles give way when the card is short (3.5 inch)", () => {
    expect(styles).toMatch(
      /@container \(max-height: \d+px\) \{\s*\.status:not\(\[data-large\]\) \.meter\[data-graph\] \.threads \{\s*display: none;/,
    );
    expect(styles).toMatch(
      /@container \(max-height: \d+px\) \{\s*\.status:not\(\[data-large\]\) \.meter\[data-graph\]\[data-card="gpu"\] \.stats,\s*\.status:not\(\[data-large\]\) \.meter\[data-graph\]\[data-card="ram"\] \.stats \{\s*display: none;/,
    );
    expect(styles).toMatch(
      /@container \(max-height: \d+px\) \{\s*\.status:not\(\[data-large\]\) \.meter\[data-graph\] \.stat:nth-child\(n \+ 4\) \{\s*display: none;/,
    );
  });

  it("keeps the second block of a card that makes room for a list (3.5 inch)", () => {
    const level = /@container \(min-height: (\d+)px\) \{[^@]*?\.from-m \{\s*display: flex/.exec(styles)?.[1];
    const height = /\.meter:has\(> \.from-m:not\(\[hidden\]\)\) \{\s*min-height: calc\((\d+)px/.exec(
      styles,
    )?.[1];
    // 18 px padding and 2 px border: .panel.
    expect(Number(height)).toBe(Number(level) + 20);
  });

  it("draws the grid lines at 25 and 75 % fainter than the middle line", () => {
    expect(styles).toMatch(/\.graph-grid,\s*\.graph-midline \{\s*stroke: var\(--track\)/);
    expect(styles).toMatch(/\.graph-grid \{\s*stroke-opacity: 0\.\d+/);
    expect(styles).not.toMatch(/\.graph-midline \{[^}]*stroke-opacity/);
  });

  it("lays the cards on the same near-transparent white glass as the tiles of the Clock", () => {
    expect(styles).toContain("--page: #07090d");
    expect(styles).toContain("--panel: rgba(255, 255, 255, 0.04)");
    expect(styles).toContain("--panel-line: rgba(255, 255, 255, 0.16)");
    expect(styles).toMatch(/\.panel \{[^}]*background: var\(--panel\)/);
    expect(styles).toMatch(/\.stat \{[^}]*background: var\(--panel-inner\)/);
  });

  it("fills the progress bars and the thread bars with a gradient from the accent to its lighter end", () => {
    expect(styles).toMatch(
      /\.bar-fill \{[^}]*linear-gradient\(to right, var\(--tone, var\(--accent\)\), var\(--tone-end/,
    );
    expect(styles).toMatch(/\.threads span \{[^}]*var\(--tone\),\s*var\(--tone-end\) var\(--load, 0%\)/);
    expect(Object.keys(cardPalette({ hue: 1, hue2: 2, theme: "dark" }))).toContain("--accent-end");
  });
});

/**
 * The pixel variables of a rule of the style sheet.
 * @param selector the selector of the rule
 * @returns the values by name
 */
function pixelsOf(selector: string): Record<string, number> {
  const block = styles.slice(styles.indexOf(`${selector} {`)).split("}")[0]!;
  return Object.fromEntries(
    Array.from(block.matchAll(/--([\w-]+): (\d+)px/g), (match) => [match[1]!, Number(match[2])]),
  );
}

describe("the head of the cards", () => {
  it.each([
    ["m", '.status[data-large][data-step="m"]', 150],
    ["l", '.status[data-large][data-step="l"]', 326],
    ["xl", '.status[data-large]:is([data-step="xl"], [data-step="xxl"])', 800],
  ] as const)("is as high in step %s as planCards counts", (step, selector, height) => {
    const css = { ...pixelsOf(".status[data-large]"), ...pixelsOf(selector) };
    const box = { width: 270, height, second: null, tiles: 0, extras: 0, others: 0 } as const;
    const plan = planCards([box], height, true, Infinity);
    expect(plan.step).toBe(step);
    // 2 is the margin above the bar.
    const head = css["title-line"]! + 2 * css["gap"]! + css["pct-line"]! + 2 + css["bar"]!;
    expect(height - plan.cards[0]!.graphHeight).toBe(head);
  });
});
