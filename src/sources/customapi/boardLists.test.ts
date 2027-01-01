import { describe, expect, it } from "vitest";
import { entriesSection, hasRoomForCells, keepsCells } from "./boardLists";
import type { BlockPlan } from "./boardPlan";
import type { CardView, EntriesView, FieldView, ValueView } from "./view";

const cell = (length: number, fill: number | null = null): ValueView => ({
  text: "x".repeat(length),
  level: "normal",
  dot: null,
  visual: fill === null ? null : { form: "bar", fill, segmented: false },
  prose: false,
});
/** A row: the length of its name and its attributes. */
type Row = readonly [name: number, ...cells: ValueView[]];
const listOf = (rows: readonly Row[], changes: Partial<EntriesView> = {}): EntriesView => ({
  show: "table",
  chart: null,
  labels: (rows[0]?.slice(1) ?? []).map(() => ""),
  total: rows.length,
  rows: rows.map(([name, ...cells]) => ({ name: "n".repeat(name), cells })),
  note: "",
  ...changes,
});
const blockOf = (list: EntriesView, width: number, fit: "least" | "compact" = "least"): BlockPlan =>
  entriesSection({ field: 0, label: "", list, width }, fit).blocks[0] as BlockPlan;
const cardOf = (...lists: EntriesView[]): CardView => ({
  title: "",
  fields: lists.map((entries): FieldView => ({
    ...cell(0),
    label: "",
    entries,
  })),
});

// An attribute needs 7.2 per character, 84 at most, and 10 before it.
const EVEN = listOf([[0, cell(10), cell(10)]]);
const UNEVEN = listOf([[0, cell(2), cell(20)]]);

describe("the attributes of a table", () => {
  it("have room up to exactly the width they need", () => {
    expect(blockOf(EVEN, 164)).toMatchObject({ widths: [72, 72], cut: 0 });
    expect(blockOf(EVEN, 163)).toMatchObject({ cut: 1 });
    expect([164, 163].map((width) => hasRoomForCells(cardOf(EVEN), width))).toEqual([true, false]);
    // A single one always has room.
    expect(hasRoomForCells(cardOf(listOf([[9, cell(20)]])), 10)).toBe(true);
  });

  it("leave room for the note about the missing ones", () => {
    // 64 for the note, and what is left goes to the long text.
    expect(blockOf(listOf([[0, cell(20), cell(20)]]), 163)).toMatchObject({ widths: [89], cut: 1 });
    expect(blockOf(UNEVEN, 115)).toMatchObject({ widths: [15], width: 105 });
    expect([89, 88].map((width) => blockOf(UNEVEN, width))).toMatchObject([
      { hasNote: true },
      { hasNote: false },
    ]);
  });

  it("have a column for their bars also when only some entries have one", () => {
    const bars = listOf([
      [1, cell(1, 5), cell(1, 5)],
      [1, cell(1), cell(1)],
    ]);
    expect(blockOf(bars, 300)).toMatchObject({ widths: [44, 44], width: 300, rowHeight: 27 });
  });

  it("have no names above a list without entries", () => {
    expect(blockOf(listOf([], { labels: ["Used"] }), 300)).toMatchObject({ head: false, height: 18 });
  });

  it("give a dot without a text less room than one beside a text", () => {
    const dot: ValueView = { ...cell(0), dot: "good" };
    expect(blockOf(listOf([[0, dot, cell(1)]]), 300)).toMatchObject({ widths: [9, 8] });
  });

  it("give only the attributes with a bar the width of one", () => {
    const bars = listOf([[0, cell(1, 5), cell(1, 5), cell(1)]]);
    expect(blockOf(bars, 300)).toMatchObject({ widths: [44, 44, 8] });
  });

  it("leave the whole width to the names when there are none", () => {
    expect(blockOf(listOf([[3]]), 300)).toMatchObject({ widths: [], width: 300 });
  });
});

describe("a box that is too high for all of its attributes", () => {
  it("has the height of those that are left, without the bar of a missing one", () => {
    const boxes = listOf([[4, cell(4), cell(4, 50)]], { show: "tiles" });
    expect(blockOf(boxes, 300, "compact")).toMatchObject({ cells: 1, cut: 1, boxHeight: 38 });
    expect(blockOf(boxes, 300)).toMatchObject({ cells: 2, cut: 0, boxHeight: 63 });
  });
});

describe("the least section of a list", () => {
  it.each([1, 2])("has one row of boxes at its natural height, with %i entries", (count) => {
    const boxes = listOf(
      Array.from({ length: count }, (): Row => [4]),
      { show: "tiles" },
    );
    expect(blockOf(boxes, 46, "compact")).toMatchObject({ height: 22, boxHeight: 22, shown: 1 });
  });
});

describe("keepsCells", () => {
  // 70 for the name and 82 and 94 for the attributes.
  const list = listOf([[20, cell(10), cell(20)]]);

  it("accepts a width in which a table keeps all attributes, or as many as before", () => {
    expect(keepsCells(cardOf(list), 246, 300)).toBe(true);
    expect(keepsCells(cardOf(list), 245, 300)).toBe(false);
    expect(keepsCells(cardOf(list), 192, 230)).toBe(true);
  });

  it("keeps 110 of a long name", () => {
    expect(keepsCells(cardOf(list), 191, 230)).toBe(false);
  });

  it("goes by every table of the card", () => {
    expect(keepsCells(cardOf(EVEN, list), 245, 300)).toBe(false);
  });
});
