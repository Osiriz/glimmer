import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DOT_COLORS } from "../constants";

// Only what is special about this card; what every card has to keep is in sourcekit/card/markup.test.ts.
const read = (file: string): string => readFileSync(new URL(file, import.meta.url), "utf8");
const markup = read("./index.html");
const script = read("./card.ts");
const styles = read("./card.css");
/** Where the sizes and the parts are: board.ts and what belongs to it. */
const board = ["../board.ts", "../boardCard.ts", "../boardLists.ts", "../boardChart.ts", "../boardPlan.ts"]
  .map(read)
  .join("\n");

/** The parts board.ts can place, without those that are drawn by a function of their own. */
const BLOCKS = [
  ...new Set([...board.matchAll(/type: ((?:"\w+"(?: \| )?)+)/g)].map((match) => match[1] ?? "")),
]
  .flatMap((types) => types.split(" | "))
  .map((type) => type.replaceAll('"', ""));

/**
 * A size of board.ts.
 * @param name the name of the constant
 * @returns its value
 */
function sizeOf(name: string): number {
  const value = new RegExp(`const ${name} = (\\d+)`).exec(board)?.[1];
  if (value === undefined) throw new Error(`board.ts has no ${name}`);
  return Number(value);
}

/**
 * The declarations of a rule of card.css.
 * @param selector the whole selector
 * @returns the text between its braces
 */
function ruleOf(selector: string): string {
  const start = styles.indexOf(`\n${selector} {`);
  if (start === -1) throw new Error(`card.css has no rule ${selector}`);
  return styles.slice(start, styles.indexOf("}", start));
}

describe("the Custom API template page", () => {
  it("has a template for every part board.ts can place and for all the page script copies", () => {
    const copied = [...script.matchAll(/copyOf\("([\w-]+)"\)/g)].map((match) => match[1] ?? "");
    expect(BLOCKS).toEqual(
      expect.arrayContaining([
        "figure",
        "line",
        "bar",
        "rings",
        "plot",
        "history",
        "states",
        "prose",
        "tiles",
        "heading",
        "table",
        "boxes",
        "chart",
      ]),
    );
    for (const id of [...BLOCKS, ...copied]) expect(markup, id).toContain(`<template id="${id}">`);
  });

  it("has every part of a template the page script fills in", () => {
    const wanted = [...script.matchAll(/part\(\w+, "\.([\w-]+)"\)/g)].map((match) => match[1] ?? "");
    expect(wanted.length).toBeGreaterThan(10);
    for (const name of wanted) expect(markup, name).toMatch(new RegExp(`class="(?:[\\w-]+ )*${name}[" ]`));
  });

  it.each(DOT_COLORS)("draws %s dots and cells, also in the editor", (color) => {
    expect(styles).toMatch(new RegExp(`\\.dot[^{]*\\[data-tone="${color}"\\]`));
    expect(styles).toMatch(new RegExp(`\\.slot[^{]*\\[data-mark="${color}"\\]`));
    expect(read("../editor/editor.css")).toMatch(new RegExp(`\\.capi-dot[^{]*\\[data-tone="${color}"\\]`));
  });

  it("uses every variable the page script sets", () => {
    const set = [...script.matchAll(/setProperty\("(--[\w-]+)"/g)].map((match) => match[1] ?? "");
    expect(set.length).toBeGreaterThan(8);
    for (const name of set) expect(styles).toContain(`var(${name}`);
  });

  // If they drift apart, values are cut on the display while the editor says that everything fits.
  it.each([
    [".grid", "gap", ["CARD_GAP"]],
    [".panel-head", "height", ["TITLE_HEIGHT"]],
    [".panel-head", "margin-bottom", ["SECTION_GAP"]],
    [".panel-columns", "column-gap", ["COLUMN_GAP"]],
    [".section", "gap", ["BLOCK_GAP"]],
    [".line", "height", ["LINE_HEIGHT"]],
    [".bar", "height", ["BAR_HEIGHT"]],
    [".states", "height", ["STATES_HEIGHT"]],
    [".ring-drawing", "max-width", ["RING_MAX_WIDTH"]],
    [".prose .label", "line-height", ["PROSE_LABEL"]],
    [".prose-text", "line-height", ["PROSE_LINE"]],
    [".tiles", "gap", ["TILE_GAP"]],
    [".heading", "line-height", ["LINE_HEIGHT"]],
    [".table", "column-gap", ["COLUMN_GAP"]],
    [".table-part", "row-gap", ["ROW_GAP"]],
    [".table-head", "height", ["TABLE_HEAD"]],
    [".chart .axis", "margin-bottom", ["CHART_LINE"]],
    [".cells", "column-gap", ["CELL_GAP"]],
    [".boxes", "gap", ["TILE_GAP"]],
    [".box-name", "line-height", ["BOX_NAME"]],
    [".box-line", "height", ["BOX_LINE"]],
  ])("has the %s %s that board.ts counts with", (selector, property, names) => {
    const sizes = names.map((name) => `${sizeOf(name)}px`).join(" ");
    expect(ruleOf(selector)).toContain(`\n  ${property}: ${sizes};`);
  });

  it("takes the height of a large value from the plan", () => {
    expect(ruleOf(".figure-value")).toContain("line-height: var(--line);");
    expect(script).toContain('setProperty("--line", `${block.height}px`)');
  });

  it("has the padding that board.ts counts with, the border included", () => {
    const [, y, x] = /padding: (\d+)px (\d+)px;/.exec(ruleOf(".panel")) ?? [];
    expect([2 * Number(x) + 2, 2 * Number(y) + 2]).toEqual([sizeOf("CARD_PAD_X"), sizeOf("CARD_PAD_Y")]);
    const [, tile] = /padding: 0 (\d+)px;/.exec(ruleOf(".tile")) ?? [];
    expect(2 * Number(tile) + 2).toBe(sizeOf("TILE_PAD_X"));
  });
});

describe("the heights with a bar", () => {
  const smallBar = Number(/height: (\d+)px/.exec(ruleOf(":is(.row, .box) .bar"))?.[1]);

  it("are what board.ts counts with for a row and a box", () => {
    const [, top, bottom] = /margin: (\d+)px 0 (\d+)px;/.exec(ruleOf(".box .bar")) ?? [];
    expect(Number(top) + smallBar + Number(bottom)).toBe(sizeOf("BOX_BAR"));
    const [, gap] = /gap: (\d+)px;/.exec(ruleOf(".row")) ?? [];
    expect(sizeOf("ROW_HEIGHT") + Number(gap) + smallBar).toBe(sizeOf("ROW_BAR_HEIGHT"));
  });
});
