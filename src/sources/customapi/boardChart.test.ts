import { describe, expect, it } from "vitest";
import { planBoard } from "./board";
import { placeCard } from "./boardCard";
import { isChart } from "./boardChart";
import { PLAIN_FIGURE } from "./constants";
import { entriesSection, listsOf, missingEntries } from "./boardLists";
import type { BlockPlan } from "./boardPlan";
import type { CardView, EntriesView, FieldView, ValueView } from "./view";

const column = (text: string): ValueView => ({
  text,
  level: "normal",
  dot: null,
  visual: { form: "bar", fill: 50, segmented: false },
  prose: false,
});
// Entries with a name and a number of a certain length.
const listOf = (
  count: number,
  name: number,
  value: number,
  changes: Partial<EntriesView> = {},
): EntriesView => ({
  show: "chart",
  chart: { cell: 0, numbers: [], format: PLAIN_FIGURE.format, min: null, max: null },
  labels: [""],
  total: count,
  rows: Array.from({ length: count }, () => ({ name: "n".repeat(name), cells: [column("1".repeat(value))] })),
  note: "",
  ...changes,
});
const chartOf = (list: EntriesView, width: number, label = ""): BlockPlan | undefined =>
  entriesSection({ field: 0, label, list, width }, "wanted").blocks.at(-1);
const cardOf = (entries: EntriesView, label = ""): CardView => ({
  title: "",
  fields: [{ ...column(""), visual: null, label, entries } satisfies FieldView],
});

describe("a larger text", () => {
  it("does not cost a list its columns", () => {
    const { cards, scale } = planBoard([cardOf(listOf(24, 2, 9))], { width: 300, height: 400 }, false);
    expect(cards[0]?.hidden).toBe(0);
    expect(scale).toBeLessThan(1.35);
    // With fewer of them there is room for a larger one.
    const few = planBoard([cardOf(listOf(8, 2, 9))], { width: 300, height: 400 }, false);
    expect(few.scale).toBeGreaterThan(scale);
  });
});

describe("a list as columns", () => {
  it("has its numbers above the columns when there is room, else an axis", () => {
    // Three characters need 6.6 each and a space of 2.
    expect(chartOf(listOf(10, 1, 3), 218)).toMatchObject({ hasValues: true, shown: 10 });
    expect(chartOf(listOf(10, 1, 3), 217)).toMatchObject({ hasValues: false, shown: 10 });
  });

  it("has its numbers above the columns also when they fit exactly", () => {
    // Five characters and the space of 2 are 35.
    expect(chartOf(listOf(10, 1, 5), 350)).toMatchObject({ hasValues: true });
  });

  it("measures only the numbers it draws", () => {
    const rows = Array.from({ length: 10 }, () => ({
      name: "n",
      cells: [column("1"), column("1".repeat(20))],
    }));
    expect(chartOf(listOf(10, 1, 1, { labels: ["", ""], rows }), 218)).toMatchObject({ hasValues: true });
  });

  it("shows as many entries as there is room for, at least one", () => {
    // 40 for the axis, 9 for each column.
    expect(chartOf(listOf(40, 1, 9), 220)).toMatchObject({ shown: 20 });
    expect(chartOf(listOf(40, 1, 9), 10)).toMatchObject({ shown: 1 });
  });

  it("names every column when they are wide, else as many as have room", () => {
    expect(chartOf(listOf(5, 30, 1), 130)).toMatchObject({ every: 1 });
    // 33 for a time of day, 10 for a column.
    expect(chartOf(listOf(20, 5, 9), 240)).toMatchObject({ every: 4 });
    expect(chartOf(listOf(20, 30, 9), 240)).toMatchObject({ every: 6 });
    expect(chartOf(listOf(20, 0, 9), 240)).toMatchObject({ every: 1 });
  });

  it("tells in its heading how many entries are missing", () => {
    const { blocks } = entriesSection(
      { field: 0, label: "Rain", list: listOf(40, 1, 9), width: 220 },
      "least",
    );
    expect(blocks).toMatchObject([{ type: "heading", more: 20 }, { type: "chart" }]);
  });

  it("takes the height that is left, and counts what has no room", () => {
    const card = cardOf(listOf(40, 1, 9));
    const { columns, more } = placeCard(
      { column: 0, row: 0, rowSpan: 1, columnSpan: 1, card, width: 220 },
      300,
    );
    // The line with the title tells about the missing entries.
    expect(columns[0]?.[0]?.blocks[0]?.height).toBe(276);
    expect(more).toBe(20);
    expect(missingEntries([], listsOf(card, 220))).toEqual({ all: 0, untold: 0 });
  });

  it("is a list without entries when there is nothing to draw", () => {
    expect(isChart(listOf(1, 1, 1))).toBe(true);
    expect(isChart(listOf(0, 1, 1, { note: "No entries" }))).toBe(false);
    expect(isChart(listOf(1, 1, 1, { chart: null }))).toBe(false);
    const { columns } = placeCard(
      {
        column: 0,
        row: 0,
        rowSpan: 1,
        columnSpan: 1,
        card: cardOf(listOf(0, 1, 1, { note: "No entries" })),
        width: 220,
      },
      300,
    );
    expect(columns[0]?.[0]?.blocks[0]?.type).toBe("table");
  });
});
