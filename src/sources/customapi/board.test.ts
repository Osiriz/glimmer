import { describe, expect, it } from "vitest";
import { CARD_GAP, planBoard } from "./board";
import type { BlockPlan, BoardPlan, CardPlan, Room } from "./board";
import type { CardView, FieldView, ListView, ValuesView } from "./view";

const PLAIN: FieldView = {
  label: "Load",
  text: "42 W",
  level: "normal",
  dot: null,
  fill: null,
  graph: null,
  prose: false,
};
const small = (changes: Partial<FieldView> = {}): FieldView => ({ ...PLAIN, ...changes });
const graph = (): FieldView => small({ graph: { line: "", axis: ["2", "1", "0"] } });
const bar = (): FieldView => small({ text: "76%", fill: 76 });
const dot = (): FieldView => small({ label: "Grid", text: "", dot: "good" });
const prose = (text: string): FieldView => small({ label: "Note", text, prose: true });
const LONG = "a long message ".repeat(12);

const values = (fields: FieldView[], title = "Solar"): ValuesView => ({ type: "values", title, fields });
const list = (total: number, changes: Partial<ListView> = {}): ListView => ({
  type: "list",
  title: "Rooms",
  total,
  rows: Array.from({ length: Math.min(40, total) }, () => bar()),
  bars: true,
  note: "",
  ...changes,
});

/** The rooms below the header, from the smallest display to the largest. */
const ROOMS: readonly Room[] = [
  { width: 300, height: 430 },
  { width: 460, height: 270 },
  { width: 460, height: 1860 },
  { width: 780, height: 430 },
  { width: 1900, height: 420 },
  { width: 700, height: 2480 },
  { width: 2300, height: 1000 },
];
const plan = (cards: CardView[], room: Room = { width: 460, height: 270 }): BoardPlan =>
  planBoard(cards, room, room.width > room.height);
const blocksOf = (card: CardPlan | undefined): BlockPlan[] =>
  (card?.columns ?? []).flat().flatMap(({ blocks }) => [...blocks]);

// The values a card shows, each once.
function shownFields(card: CardPlan): number[] {
  const fields = blocksOf(card).flatMap((block) => {
    if (block.type === "tiles") return block.tiles.map((tile) => tile.field);
    return "field" in block ? [block.field] : [];
  });
  return [...new Set(fields)].toSorted((a, b) => a - b);
}
const plotHeight = (card: CardPlan | undefined): number =>
  blocksOf(card).find(({ type }) => type === "plot")?.height ?? 0;
const typesOf = (card: CardPlan | undefined): string[] => blocksOf(card).map(({ type }) => type);

const EVERYTHING = values([graph(), bar(), graph(), bar(), small(), dot(), prose(LONG), small()]);
const BOARDS: readonly [string, CardView[]][] = [
  ["one value", [values([small()], "")]],
  ["one card", [values([graph(), bar(), small(), dot()])]],
  ["two cards", [values([graph(), bar()]), list(10)]],
  ["three cards", [values([graph(), bar()]), list(10), values([small(), dot(), small()])]],
  ["four full cards", [EVERYTHING, EVERYTHING, list(200), values([prose(LONG), bar(), prose(LONG)])]],
];

describe.each(BOARDS)("planBoard: %s", (_name, cards) => {
  it.each(ROOMS)("stays inside $width x $height and counts what is missing", (room) => {
    const { scale, columns, rows, cards: plans } = plan(cards, room);
    expect(scale).toBeGreaterThanOrEqual(1);
    const height = rows.reduce((total, row) => total + row, 0) + CARD_GAP * (rows.length - 1);
    expect(height).toBeLessThanOrEqual(room.height / scale + 0.01);
    expect(plans).toHaveLength(cards.length);
    plans.forEach((card, index) => {
      expect(card.column).toBeLessThan(columns);
      expect(card.row + card.rowSpan).toBeLessThanOrEqual(rows.length);
      const view = cards[index] as CardView;
      if (view.type === "list") {
        const [block] = blocksOf(card);
        expect(block?.type === "rows" && block.shown + card.hidden).toBe(view.total);
        return;
      }
      const shown = shownFields(card);
      expect(shown).toHaveLength(view.fields.length - card.hidden);
      expect(shown[0]).toBe(0);
      for (const block of blocksOf(card)) {
        if (block.type !== "tiles") continue;
        // Rows without a hole.
        expect(block.tiles.reduce((total, { span }) => total + span, 0)).toBe(block.columns);
      }
    });
  });

  it("gives no two cards the same place", () => {
    for (const room of ROOMS) {
      const cells = plan(cards, room).cards.flatMap(({ column, row, rowSpan }) =>
        Array.from({ length: rowSpan }, (_value, index) => `${column}/${row + index}`),
      );
      expect(new Set(cells).size).toBe(cells.length);
    }
  });
});

describe("planBoard: the division", () => {
  const cards = [values([bar()]), values([bar()]), values([bar()]), values([bar()])];

  it("puts cards side by side on a wide display and below each other on a high one", () => {
    const two = [values([graph(), bar(), small()]), values([graph(), bar(), small()])];
    expect(plan(two, { width: 460, height: 270 }).columns).toBe(2);
    expect(plan(two, { width: 300, height: 430 }).columns).toBe(1);
    expect(plan(cards, { width: 1900, height: 420 }).columns).toBe(4);
    expect(plan(cards, { width: 460, height: 270 }).columns).toBe(2);
  });

  it("makes the first of three cards as high as the other two", () => {
    const { cards: plans, columns } = plan([values([graph(), bar(), small()]), ...cards.slice(0, 2)]);
    expect(columns).toBe(2);
    expect(plans.map(({ rowSpan }) => rowSpan)).toEqual([2, 1, 1]);
  });

  it("writes larger when there is room", () => {
    const card = [values([graph(), bar()])];
    expect(plan(card, { width: 700, height: 1200 }).scale).toBeGreaterThan(plan(card).scale);
  });

  it("gives real heights also where not even the first values fit", () => {
    for (const room of [
      { width: 140, height: 40 },
      { width: 300, height: 120 },
      { width: 220, height: 190 },
    ]) {
      const { rows, cards: plans } = plan([values([bar()]), list(3), values([small()])], room);
      expect(plans).toHaveLength(3);
      expect(rows.every(Number.isFinite)).toBe(true);
    }
    // Nothing but first values, and even they are too high.
    for (const card of [values([small()]), values([bar()]), values([graph()]), list(1)])
      expect(plan([card], { width: 140, height: 5 }).rows.every(Number.isFinite)).toBe(true);
  });

  it("does not fail without a card", () => {
    expect(plan([]).cards).toEqual([]);
  });
});

const sizeOf = (text: string) => {
  const [first] = blocksOf(plan([values([small({ text }), bar()])], { width: 300, height: 430 }).cards[0]);
  return first?.type === "figure" ? first.size : 0;
};

describe("planBoard: a card", () => {
  it("shows a single value as large as it can", () => {
    const [short] = plan([values([small({ text: "7" })])]).cards;
    const [long] = plan([values([small({ text: "76% of 100% MW" })])]).cards;
    const [shortBlock, longBlock] = [blocksOf(short)[0], blocksOf(long)[0]];
    if (shortBlock?.type !== "figure" || longBlock?.type !== "figure") throw new Error("expected figures");
    expect(shortBlock.alone && longBlock.alone).toBe(true);
    expect(shortBlock.size).toBeGreaterThan(longBlock.size);
  });

  it("puts the first value large, then graphs and bars, then small values as tiles", () => {
    const [card] = plan([values([small(), dot(), bar(), small()])], { width: 300, height: 430 }).cards;
    expect(typesOf(card)).toEqual(["figure", "line", "bar", "tiles"]);
    expect(shownFields(card as CardPlan)).toEqual([0, 1, 2, 3]);
  });

  it("puts four tiles in two rows of two", () => {
    const [card] = plan([values([bar(), small(), small(), small(), small()])], {
      width: 300,
      height: 430,
    }).cards;
    const tiles = blocksOf(card).flatMap((block) => (block.type === "tiles" ? [block.tiles.length] : []));
    expect(tiles).toEqual([2, 2]);
  });

  it("writes a long text over at most three lines", () => {
    const [card] = plan([values([prose(LONG), prose(LONG), prose("short")])], {
      width: 300,
      height: 430,
    }).cards;
    const lines = blocksOf(card).flatMap((block) => (block.type === "prose" ? [block.lines] : []));
    expect(lines).toEqual([3, 3]);
    expect(typesOf(card)).toContain("tiles");
  });

  it("gives a graph the height that is left", () => {
    const high = plan([values([graph()])], { width: 300, height: 430 }).cards[0];
    const low = plan([values([graph()])], { width: 300, height: 200 }).cards[0];
    expect(plotHeight(high)).toBeGreaterThan(plotHeight(low));
    expect(plotHeight(low)).toBeGreaterThanOrEqual(28);
  });

  it("leaves out the last values, not the first, when there is no room", () => {
    const [card] = plan([EVERYTHING], { width: 300, height: 160 }).cards;
    expect(card?.hidden).toBeGreaterThan(0);
    expect(shownFields(card as CardPlan)).toEqual(
      Array.from({ length: 8 - (card?.hidden ?? 0) }, (_value, index) => index),
    );
  });

  it("writes a long first value smaller", () => {
    expect(sizeOf("123,456,789,012 kWh/m²")).toBeLessThan(sizeOf("42 W"));
  });

  it("keeps the first value of every card even without any room", () => {
    const { cards } = plan([EVERYTHING, EVERYTHING, EVERYTHING, EVERYTHING], { width: 300, height: 90 });
    for (const card of cards) expect(shownFields(card)[0]).toBe(0);
  });

  it("does without names", () => {
    const fields = [prose(LONG), small(), small(), graph()].map((view) => ({ ...view, label: "" }));
    expect(plan([values(fields, "")], { width: 300, height: 430 }).cards[0]?.hidden).toBe(0);
    expect(plan([values([small({ label: "" })], "")]).cards[0]?.hidden).toBe(0);
  });
});

describe("planBoard: a list", () => {
  it("shows all entries when they fit, in columns on a wide display", () => {
    const [narrow] = plan([list(8)], { width: 300, height: 430 }).cards;
    const [wide] = plan([list(20)], { width: 1900, height: 420 }).cards;
    expect(narrow?.hidden).toBe(0);
    expect(wide?.hidden).toBe(0);
    expect(blocksOf(wide)[0]).toMatchObject({ type: "rows", shown: 20 });
    const [block] = blocksOf(wide);
    expect(block?.type === "rows" && block.columns).toBeGreaterThan(1);
  });

  it("keeps a line for the number of missing entries when it has no title", () => {
    const room = { width: 300, height: 430 };
    const [untitled] = plan([list(300, { title: "" })], room).cards;
    const [titled] = plan([list(300)], room).cards;
    expect(untitled?.hidden).toBe(titled?.hidden);
  });

  it("has room for a list without entries", () => {
    const [card] = plan([list(0, { bars: false, note: "Nothing" })]).cards;
    expect(card?.hidden).toBe(0);
    expect(blocksOf(card)[0]).toMatchObject({ type: "rows", shown: 0 });
  });
});
