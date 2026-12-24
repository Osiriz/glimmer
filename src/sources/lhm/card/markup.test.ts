import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cardPalette } from "../../../sourcekit/cardPalette";

// The page script is not run in the tests (no DOM): this keeps the style sheet in step with the palette.
const styles = readFileSync(new URL("./card.css", import.meta.url), "utf8");

describe("the LibreHardwareMonitor template page", () => {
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
