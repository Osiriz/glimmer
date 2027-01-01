import { describe, expect, it } from "vitest";
import { boardOf, CARD_GAP, planBoard } from "./board";
import type { BoardPlan, Room } from "./board";
import type { CardPlan } from "./boardCard";
import type { BlockPlan } from "./boardPlan";
import type { CardView, EntriesView, FieldView, ValueView } from "./view";

const PLAIN: FieldView = {
  label: "Load",
  text: "42 W",
  level: "normal",
  dot: null,
  visual: null,
  prose: false,
  entries: null,
};
const small = (changes: Partial<FieldView> = {}): FieldView => ({ ...PLAIN, ...changes });
const graph = (): FieldView => small({ visual: { form: "plot", line: "", area: "", axis: ["2", "1", "0"] } });
const bar = (): FieldView => small({ text: "76%", visual: { form: "bar", fill: 76, segmented: false } });
const dot = (): FieldView => small({ label: "Grid", text: "", dot: "good" });
const prose = (text: string): FieldView => small({ label: "Note", text, prose: true });
const LONG = "a long message ".repeat(12);

const values = (fields: FieldView[], title = "Solar"): CardView => ({ title, fields });
// Entries with as many attributes as there are labels, a bar for the first of them.
const entries = (total: number, changes: Partial<EntriesView> = {}): EntriesView => {
  const { labels = [""] } = changes;
  return {
    show: "table",
    chart: null,
    labels,
    total,
    rows: Array.from({ length: Math.min(40, total) }, () => ({
      name: "Load",
      cells: labels.map((_label, index) => (index === 0 ? bar() : small())),
    })),
    note: "",
    ...changes,
  };
};
const listField = (label: string, view: EntriesView): FieldView => small({ label, text: "", entries: view });
// A list as the only field of its card, named by the title: how lists of version 0.19.0 are read.
const list = (total: number, changes: Partial<EntriesView> = {}, title = "Rooms"): CardView =>
  values([listField("", entries(total, changes))], title);
const NO_BARS = (total: number): Partial<EntriesView> => ({
  rows: Array.from({ length: total }, () => ({ name: "Load", cells: [small()] })),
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
    if (block.type === "rings") return [...block.fields];
    return "field" in block ? [block.field] : [];
  });
  return [...new Set(fields)].toSorted((a, b) => a - b);
}
const plotHeight = (card: CardPlan | undefined): number =>
  blocksOf(card).find(({ type }) => type === "plot")?.height ?? 0;
// The height of what is drawn for the only value of a card.
const visualHeight = (view: FieldView, type: string, height: number): number =>
  blocksOf(plan([values([view])], { width: 300, height }).cards[0]).find((each) => each.type === type)
    ?.height ?? 0;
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
      const total = view.fields[0]?.entries?.total;
      if (total !== undefined) {
        const [block] = blocksOf(card);
        expect(block?.type === "table" && block.shown + card.hidden).toBe(total);
        return;
      }
      const shown = shownFields(card);
      expect(shown).toHaveLength(view.fields.length - card.hidden);
      expect(shown[0]).toBe(0);
      for (const block of blocksOf(card)) {
        if (block.type !== "tiles") continue;
        // Rows without a hole.
        expect(block.tiles.reduce((sum, { span }) => sum + span, 0)).toBe(block.columns);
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

// The width of a table with one entry on a card of the display.
const drawnWidth = (cell: ValueView, name = "a"): number => {
  const view = entries(1, { labels: ["Load"], rows: [{ name, cells: [cell] }] });
  const block = blockOf(plan([values([listField("", view)])], { width: 300, height: 400 }).cards[0], "table");
  return block.type === "table" ? block.width : 0;
};

const columnsShown = (width: number, view: EntriesView): number => {
  const block = blockOf(plan([values([listField("", view)])], { width, height: 200 }).cards[0], "table");
  return block.type === "table" ? block.widths.length : 0;
};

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

// The height of a small value below a graph.
const heightOf = (view: FieldView): number => {
  const [card] = plan([values([graph(), view])], { width: 300, height: 430 }).cards;
  return blocksOf(card).find(({ type }) => type === "tiles")?.height ?? 0;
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

  it("gives the bars of a history the height that is left, but not a strip of states", () => {
    const track = { points: [], end: 0, spanMs: 1, gapMs: 1 };
    const bars = small({ visual: { form: "history", track, axis: ["2", "1", "0"] } });
    const states = small({ dot: "good", visual: { form: "states", track } });
    expect(visualHeight(bars, "history", 430)).toBeGreaterThan(visualHeight(bars, "history", 200));
    expect(visualHeight(states, "states", 430)).toBe(visualHeight(states, "states", 200));
    expect(visualHeight(states, "states", 200)).toBeGreaterThan(0);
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

  it("writes the first value larger where height is left, but not an unknown one", () => {
    const sizes = ["42 W", "—"].map((text) => {
      const [card] = plan([values([small({ text }), dot()])], { width: 300, height: 200 }).cards;
      const [first] = blocksOf(card);
      return first?.type === "figure" ? first.size : 0;
    });
    expect(sizes[0]).toBeGreaterThan(26);
    expect(sizes[1]).toBe(26);
    // Without a name it has the whole width.
    const [unnamed] = plan([values([small({ label: "", text: "128,455.27 kWh" }), dot()])], {
      width: 300,
      height: 200,
    }).cards;
    const [first] = blocksOf(unnamed);
    expect(first?.type === "figure" && first.size).toBeGreaterThan(26);
  });

  it("has lower tiles for nothing but dots", () => {
    expect(heightOf(dot())).toBeGreaterThan(0);
    expect(heightOf(dot())).toBeLessThan(heightOf(small()));
  });

  it("shows something of every card before more of one", () => {
    const cards = [values([graph(), small()]), list(5), values([small(), small(), dot()]), list(40)];
    const { cards: plans } = plan(cards, { width: 300, height: 430 });
    for (const card of plans) expect(card.dropped).toBeLessThanOrEqual(1);
    expect((plans[3]?.hidden ?? 0) - 35).toBeGreaterThanOrEqual(0);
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
    expect(blocksOf(wide)[0]).toMatchObject({ type: "table", shown: 20 });
    const [block] = blocksOf(wide);
    expect(block?.type === "table" && block.columns).toBeGreaterThan(1);
  });

  it("keeps a line for the number of missing entries when it has no title", () => {
    const room = { width: 300, height: 430 };
    const [untitled] = plan([list(300, {}, "")], room).cards;
    const [titled] = plan([list(300)], room).cards;
    expect(untitled?.hidden).toBe(titled?.hidden);
  });

  it("has room for a list without entries", () => {
    const [card] = plan([list(0, { note: "Nothing" })]).cards;
    expect(card?.hidden).toBe(0);
    expect(blocksOf(card)[0]).toMatchObject({ type: "table", shown: 0 });
  });
});

const LABELS = ["Used", "Free", "Temp", "Active"];
// Entries that all have the same name and the same text in every attribute.
const alike = (total: number, name: string, text: string, cells: number): EntriesView["rows"] =>
  Array.from({ length: total }, () => ({
    name,
    cells: Array.from({ length: cells }, () => small({ text })),
  }));
const TABLE = listField("Disks", entries(12, { labels: LABELS }));
const BOXES = listField("Disks", entries(12, { labels: LABELS, show: "tiles" }));
const MIXED: readonly [string, CardView[]][] = [
  ["a table between values", [values([small(), TABLE, small(), dot()], "")]],
  ["boxes and a graph", [values([BOXES, graph()])]],
  ["two lists", [values([TABLE, listField("", entries(3))], "")]],
  ["many lists", [values([TABLE, BOXES, TABLE]), values([BOXES]), list(200), values([bar(), TABLE])]],
];

// The height of what stands in a column of a card.
function contentHeight(card: CardPlan): number {
  const heights = card.columns.map((sections) => {
    const each = sections.map(({ blocks }) =>
      blocks.reduce((total, { height }) => total + height, 3 * (blocks.length - 1)),
    );
    return each.reduce((total, height) => total + height, card.gap * (each.length - 1));
  });
  return Math.max(...heights);
}
const blockOf = (card: CardPlan | undefined, type: "table" | "boxes") => {
  const block = blocksOf(card).find((each) => each.type === type);
  if (block?.type !== "table" && block?.type !== "boxes") throw new Error(`no ${type}`);
  return block;
};

describe.each(MIXED)("planBoard: %s", (_name, cards) => {
  it.each(ROOMS)("stays inside its cards on $width x $height and counts what is missing", (room) => {
    const { rows, cards: plans } = plan(cards, room);
    plans.forEach((card, index) => {
      const view = cards[index] as CardView;
      const own = rows
        .slice(card.row, card.row + card.rowSpan)
        .reduce((total, row) => total + row + CARD_GAP);
      const title = view.title === "" && card.more === 0 ? 0 : 24;
      // One line of a list is always there, even when the card is too low for it.
      const least = blocksOf(card).length <= 2;
      if (!least) expect(contentHeight(card)).toBeLessThanOrEqual(own - 20 - title + 0.01);
      const missing = blocksOf(card).flatMap((block) =>
        "shown" in block ? [(view.fields[block.field]?.entries?.total ?? 0) - block.shown] : [],
      );
      expect(card.hidden).toBe(card.dropped + missing.reduce((total, each) => total + each, 0));
    });
  });
});

// A table with one entry on a card.
const tableOf = (labels: string[], width: number) => {
  const rows = [{ name: "A rather long name", cells: labels.map(() => small({ text: "12.5 °C" })) }];
  const view = entries(1, { labels, rows });
  const block = blockOf(plan([values([listField("", view)])], { width, height: 200 }).cards[0], "table");
  if (block.type !== "table") throw new Error("expected a table");
  return block;
};

// A list of short names with the same attributes.
const namedList = (total: number, cells: ValueView[]) =>
  entries(total, {
    labels: cells.map(() => "Goals"),
    rows: Array.from({ length: total }, () => ({ name: "Alex", cells })),
  });

describe("planBoard: a list among values", () => {
  it("shows every entry before a graph gets the height that is left", () => {
    const [card] = plan([values([graph(), TABLE])], { width: 460, height: 1860 }).cards;
    expect(card?.hidden).toBe(0);
    expect(plotHeight(card)).toBeGreaterThan(64);
  });

  it("tells the missing entries beside its name, without one in the title of the card", () => {
    const room = { width: 300, height: 200 };
    const [named] = plan([values([listField("Disks", entries(30))], "")], room).cards;
    expect(named?.more).toBe(0);
    const [first] = blocksOf(named);
    expect(first?.type === "heading" && first.more).toBe(named?.hidden);
    const [unnamed] = plan([values([listField("", entries(30))], "")], room).cards;
    expect(unnamed?.more).toBe(unnamed?.hidden);
  });

  it("leaves out the last attributes that have no room, but always has the first", () => {
    const long = small({ text: "a very long text" });
    const rows = [{ name: "A rather long name", cells: LABELS.map(() => long) }];
    const wide = entries(1, { labels: LABELS, rows });
    expect([columnsShown(700, wide), columnsShown(326, wide), columnsShown(140, wide)]).toEqual([4, 2, 1]);
    const single = entries(1, { labels: ["Used"], rows: [{ name: "a", cells: [long] }] });
    expect(columnsShown(140, single)).toBe(1);
    expect(columnsShown(300, entries(3, { labels: [] }))).toBe(0);
  });

  it("does not write larger at the expense of an attribute", () => {
    const { scale, cards } = plan([values([TABLE])], { width: 700, height: 1200 });
    const block = blockOf(cards[0], "table");
    expect(scale).toBeGreaterThan(1);
    expect(block.type === "table" && block.widths).toHaveLength(LABELS.length);
  });

  it("has room for a dot, alone and beside its text", () => {
    const cells = [dot(), small({ text: "ok", dot: "good" }), small({ text: "ok" })];
    const view = entries(1, { labels: ["", "", ""], rows: [{ name: "a", cells }] });
    const block = blockOf(plan([values([listField("", view)])]).cards[0], "table");
    const [alone = 0, both = 0, text = 0] = block.type === "table" ? block.widths : [];
    expect(alone).toBeGreaterThanOrEqual(9);
    expect(both).toBeGreaterThanOrEqual(text + 14);
  });

  it("gives several bars a width of their own", () => {
    const rows = [
      { name: "a", cells: [bar(), small({ text: "1", visual: { form: "bar", fill: 5, segmented: false } })] },
    ];
    const block = blockOf(
      plan([values([listField("", entries(1, { labels: ["", ""], rows }))])]).cards[0],
      "table",
    );
    expect(block.type === "table" && block.widths.every((width) => width >= 44)).toBe(true);
  });

  it("makes a table only as wide as its own entries need, but not one with a bar", () => {
    const short = drawnWidth(small({ text: "3.52" }));
    const full = drawnWidth(small({ text: "3.52", visual: { form: "bar", fill: 5, segmented: false } }));
    expect(short).toBeLessThan(full / 2);
    expect(drawnWidth(small({ text: "3.52" }), "a longer name")).toBeGreaterThan(short);
    expect(
      drawnWidth(small({ text: "3.52" }), "a name that is much longer than the whole card is wide"),
    ).toBe(full);
  });

  it("counts the attributes without room, in a line of their own when none has a name", () => {
    const unnamed = LABELS.map(() => "");
    expect(tableOf(LABELS, 700).cut).toBe(0);
    expect(tableOf(LABELS, 180).cut).toBe(LABELS.length - tableOf(LABELS, 180).widths.length);
    expect(tableOf(LABELS, 180).cut).toBeGreaterThan(0);
    expect(tableOf(unnamed, 700).head).toBe(false);
    expect(tableOf(unnamed, 180)).toMatchObject({ head: true });
  });

  it("shows all entries of a long list before the rows of a short one get higher", () => {
    const card = values([listField("A", entries(3, NO_BARS(3))), listField("B", entries(8, NO_BARS(8)))]);
    const narrow = { ...card, fields: card.fields.map((field) => ({ ...field, label: "" })) };
    const [placed] = plan([narrow], { width: 180, height: 320 }).cards;
    expect(placed?.hidden).toBe(0);
  });

  it("leaves a short list side by side as long as a long one needs the height", () => {
    const card = values([
      listField("", namedList(12, [])),
      listField("Scorers", namedList(3, [small({ text: "14" })])),
    ]);
    for (let height = 190; height < 260; height += 10)
      expect(plan([card], { width: 300, height }).cards[0]?.hidden).toBe(0);
  });

  it("puts short names side by side instead of leaving them out", () => {
    const rows = Array.from({ length: 12 }, () => ({ name: "Alex", cells: [] }));
    const names = entries(12, { labels: [], rows });
    const [card] = plan([values([listField("", names)])], { width: 300, height: 180 }).cards;
    expect(card?.hidden).toBe(0);
    expect(blockOf(card, "table").columns).toBeGreaterThan(1);
  });

  it("writes larger although an attribute has no room, when that costs no other one", () => {
    const cells = [small({ text: "12 min" }), small({ text: "x".repeat(40) })];
    const view = (name: string, length: number): EntriesView =>
      entries(length, { labels: ["Delay", "Remark"], rows: Array.from({ length }, () => ({ name, cells })) });
    const drawn = (name: string, length = 4) =>
      plan([values([listField("", view(name, length))])], { width: 200, height: 430 });
    expect(blockOf(drawn("York").cards[0], "table")).toMatchObject({ cut: 1 });
    expect(drawn("York").scale).toBeGreaterThan(1);
    expect(drawn("A name that needs the width").scale).toBe(1);
    // Fewer entries are a loss as well.
    expect(drawn("York", 30).scale).toBe(1);
  });

  it("has boxes with fewer attributes where they are too high", () => {
    const cells = (height: number): number => {
      const block = blockOf(plan([values([BOXES])], { width: 300, height }).cards[0], "boxes");
      return block.type === "boxes" ? block.cells : 0;
    };
    expect(cells(400)).toBe(4);
    expect(cells(130)).toBeLessThan(4);
    const names = listField("", entries(4, { labels: [], show: "tiles" }));
    expect(plan([values([names])], { width: 300, height: 300 }).cards[0]?.hidden).toBe(0);
  });

  it("rather shows a list with few entries than none", () => {
    const [card] = plan([values([small(), BOXES], "")], { width: 296, height: 118 }).cards;
    expect(card?.dropped).toBe(0);
    expect(card?.hidden).toBeGreaterThan(0);
  });
});

// One block in short: what it is, its value, its height and what else decides how it looks.
function describeBlock(block: BlockPlan): string {
  switch (block.type) {
    case "figure":
      return `figure ${block.field} ${block.height} ${block.size}${block.alone ? " alone" : ""}`;
    case "prose":
      return `prose ${block.field} ${block.height} ${block.lines}`;
    case "tiles":
      return `tiles ${block.height} ${block.columns}(${block.tiles.map(({ field, span }) => `${field}x${span}`).join()})`;
    case "table":
      return `table ${block.shown}/${block.columns}x${block.perColumn}x${block.rowHeight}=${block.height}`;
    case "boxes":
      return `boxes ${block.shown}/${block.columns}x${block.boxHeight}=${block.height} cells ${block.cells}`;
    case "heading":
      return `heading ${block.height} +${block.more}`;
    case "rings":
      return `rings ${block.fields.join()} ${block.height}`;
    default:
      return `${block.type} ${block.field} ${block.height}`;
  }
}

// A plan in short: text size, columns and heights of the rows, then a line per card.
function describePlan({ scale, columns, rows, cards }: BoardPlan): string[] {
  const lines = cards.map((card) => {
    const content = card.columns.map((sections) =>
      sections.map(({ blocks }) => blocks.map(describeBlock).join(", ")).join(" ; "),
    );
    return `${card.column}/${card.row}/${card.rowSpan} gap ${card.gap} hidden ${card.hidden}: ${content.join(" || ")}`;
  });
  return [`${scale} | ${columns} | ${rows.join(" ")}`, ...lines];
}

// What is decided by calculation, to the pixel. When a change of the layout is wanted, look at the pictures of the
// cards first, then take the new plans.
const PLANS: readonly [string, CardView[], Room, string[]][] = [
  [
    "single",
    [values([small()])],
    { width: 460, height: 270 },
    ["1.85 | 1 | 145", "0/0/1 gap 6 hidden 0: figure 0 101 58 alone"],
  ],
  [
    "single wide text, no names",
    [values([small({ label: "", text: "76% of 100 MW" })], "")],
    { width: 300, height: 430 },
    ["1.2 | 1 | 358", "0/0/1 gap 6 hidden 0: figure 0 338 25 alone"],
  ],
  [
    "graph and tiles",
    [values([graph(), small(), dot(), small()])],
    { width: 300, height: 430 },
    [
      "1.5 | 1 | 286",
      "0/0/1 gap 6 hidden 0: figure 0 30 26, plot 0 129 ; tiles 34 2(1x1,2x1) ; tiles 34 2(3x2)",
    ],
  ],
  [
    "wide tiles",
    [
      values([
        bar(),
        small({ label: "Status", text: "charging slowly" }),
        small(),
        small({ label: "A rather long name here" }),
        dot(),
        small(),
      ]),
    ],
    { width: 300, height: 300 },
    [
      "1.1 | 1 | 272",
      "0/0/1 gap 6 hidden 0: figure 0 50 44, bar 0 9 ; tiles 49 3(1x2,2x1) ; tiles 49 3(3x2,4x1) ; tiles 49 3(5x3)",
    ],
  ],
  [
    "prose",
    [values([prose(LONG), prose("x".repeat(50)), prose("short")])],
    { width: 300, height: 430 },
    ["1.5 | 1 | 286", "0/0/1 gap 14 hidden 0: prose 0 65 3 ; prose 1 65 3 ; tiles 52 1(2x1)"],
  ],
  [
    "prose no label",
    [values([small({ label: "", text: "y".repeat(60), prose: true }), small()], "")],
    { width: 300, height: 200 },
    ["1.65 | 1 | 121", "0/0/1 gap 6 hidden 0: prose 0 51 3 ; tiles 44 1(1x1)"],
  ],
  [
    "long name",
    [values([small({ label: "Energy of the whole house today", text: "1,234 kWh" }), bar()])],
    { width: 300, height: 130 },
    ["1 | 1 | 130", "0/0/1 gap 14 hidden 0: figure 0 30 26 ; line 1 18, bar 1 9"],
  ],
  [
    "first prose medium",
    [values([prose("medium long text"), bar()])],
    { width: 300, height: 130 },
    ["1.1 | 1 | 118", "0/0/1 gap 13 hidden 0: prose 0 31 1 ; line 1 18, bar 1 9"],
  ],
  [
    "dot alone",
    [values([dot()])],
    { width: 460, height: 270 },
    ["1.85 | 1 | 145", "0/0/1 gap 14 hidden 0: tiles 44 1(0x1)"],
  ],
  [
    "four in a row",
    [values([bar(), small(), small(), small(), small()])],
    { width: 400, height: 120 },
    ["1 | 1 | 120", "0/0/1 gap 6 hidden 0: line 0 18, bar 0 9 ; tiles 40 4(1x1,2x1,3x1,4x1)"],
  ],
  [
    "five tiles",
    [values([bar(), small(), small(), small(), small(), small()])],
    { width: 300, height: 180 },
    [
      "1 | 1 | 180",
      "0/0/1 gap 6 hidden 0: figure 0 43 38, bar 0 9 ; tiles 34 3(1x1,2x1,3x1) ; tiles 34 3(4x1,5x2)",
    ],
  ],
  [
    "two columns",
    [EVERYTHING],
    { width: 1000, height: 400 },
    [
      "1.35 | 1 | 296",
      "0/0/1 gap 6 hidden 0: figure 0 30 26, plot 0 183 ; line 1 18, bar 1 9 || line 2 18, plot 2 84 ; line 3 18, bar 3 9 ; prose 6 65 3 ; tiles 34 3(4x1,5x1,7x1)",
    ],
  ],
  [
    "two columns low",
    [EVERYTHING],
    { width: 780, height: 160 },
    [
      "1 | 1 | 160",
      "0/0/1 gap 6 hidden 4: figure 0 30 26, plot 0 47 ; line 1 18, bar 1 9 || line 2 18, plot 2 59 ; line 3 18, bar 3 9",
    ],
  ],
  [
    "two columns from",
    [values([bar(), bar(), bar(), bar()])],
    { width: 486, height: 100 },
    ["1 | 1 | 100", "0/0/1 gap 14 hidden 2: figure 0 43 38, bar 0 9 || line 1 18, bar 1 9"],
  ],
  [
    "untitled low",
    [{ ...EVERYTHING, title: "" }],
    { width: 300, height: 160 },
    ["1 | 1 | 160", "0/0/1 gap 6 hidden 6: figure 0 30 26, plot 0 47 ; line 1 18, bar 1 9"],
  ],
  [
    "list wide",
    [list(20)],
    { width: 1900, height: 420 },
    ["1.85 | 1 | 227", "0/0/1 gap 14 hidden 0: table 20/4x5x33=181"],
  ],
  [
    "list low",
    [list(30)],
    { width: 460, height: 120 },
    ["1 | 1 | 120", "0/0/1 gap 14 hidden 26: table 4/2x2x36=76"],
  ],
  [
    "list untitled fits",
    [list(3, {}, "")],
    { width: 300, height: 120 },
    ["1.1 | 1 | 109", "0/0/1 gap 14 hidden 0: table 3/1x3x27=89"],
  ],
  [
    "two high",
    [values([graph(), bar()]), list(10)],
    { width: 300, height: 430 },
    [
      "1 | 1 | 159 263",
      "0/0/1 gap 6 hidden 0: figure 0 30 26, plot 0 46 ; line 1 18, bar 1 9",
      "0/1/1 gap 14 hidden 3: table 7/1x7x27=213",
    ],
  ],
  [
    "three",
    [values([graph(), bar()]), list(10), values([small(), dot(), small()])],
    { width: 780, height: 430 },
    [
      "1.1 | 3 | 390",
      "0/0/1 gap 6 hidden 0: figure 0 30 26, plot 0 277 ; line 1 18, bar 1 9",
      "1/0/1 gap 14 hidden 0: table 10/1x10x31=346",
      "2/0/1 gap 14 hidden 0: figure 0 50 44 ; tiles 52 2(1x1,2x1)",
    ],
  ],
  [
    "three high",
    [values([graph(), bar(), graph(), bar()]), values([bar()]), values([small()])],
    { width: 700, height: 1200 },
    [
      "1.85 | 1 | 474 86 74",
      "0/0/1 gap 6 hidden 0: figure 0 30 26, plot 0 149 ; line 1 18, bar 1 9 ; line 2 18, plot 2 149 ; line 3 18, bar 3 9",
      "0/1/1 gap 14 hidden 0: figure 0 30 26, bar 0 9",
      "0/2/1 gap 14 hidden 0: figure 0 30 26",
    ],
  ],
  [
    "three left",
    [EVERYTHING, values([bar()]), values([small()])],
    { width: 460, height: 400 },
    [
      "1 | 2 | 293 100",
      "0/0/2 gap 6 hidden 0: line 0 18, plot 0 42 ; line 1 18, bar 1 9 ; line 2 18, plot 2 42 ; line 3 18, bar 3 9 ; prose 6 65 3 ; tiles 34 2(4x1,5x1) ; tiles 34 2(7x2)",
      "1/0/1 gap 14 hidden 0: figure 0 50 44, bar 0 9",
      "1/1/1 gap 14 hidden 0: figure 0 50 44",
    ],
  ],
  [
    "mixed low",
    [EVERYTHING, values([bar()]), list(5)],
    { width: 460, height: 200 },
    [
      "1 | 2 | 116 76",
      "0/0/2 gap 6 hidden 5: line 0 18, plot 0 35 ; line 1 18, bar 1 9 ; line 2 18, plot 2 35",
      "1/0/1 gap 14 hidden 0: figure 0 50 44, bar 0 9",
      "1/1/1 gap 14 hidden 4: table 1/1x1x32=32",
    ],
  ],
  [
    "list and value",
    [list(12, NO_BARS(12)), values([bar()])],
    { width: 300, height: 430 },
    [
      "1.2 | 1 | 245 106",
      "0/0/1 gap 14 hidden 0: table 12/2x6x28=188",
      "0/1/1 gap 14 hidden 0: figure 0 49 43, bar 0 9",
    ],
  ],
  [
    "squeezed",
    [EVERYTHING, EVERYTHING, EVERYTHING, EVERYTHING],
    { width: 300, height: 90 },
    [
      "1 | 1 | 93 93 93 93",
      "0/0/1 gap 14 hidden 7: line 0 18, plot 0 28",
      "0/1/1 gap 14 hidden 7: line 0 18, plot 0 28",
      "0/2/1 gap 14 hidden 7: line 0 18, plot 0 28",
      "0/3/1 gap 14 hidden 7: line 0 18, plot 0 28",
    ],
  ],
  [
    "two high displays",
    [values([graph(), small()]), values([small(), small(), dot()])],
    { width: 700, height: 2480 },
    [
      "1.85 | 1 | 1219 114",
      "0/0/1 gap 14 hidden 0: figure 0 30 26, plot 0 744 ; tiles 34 1(1x1)",
      "0/1/1 gap 6 hidden 0: figure 0 30 26 ; tiles 34 2(1x1,2x1)",
    ],
  ],
  [
    "a long list beside two cards",
    [
      values([
        listField("", entries(30, { labels: LABELS })),
        small({ text: "", dot: "good", label: "A rather long name here" }),
        listField("", entries(5)),
      ]),
      values([small({ label: "", text: "1,234 kWh" })], ""),
      values([
        small({ label: "A rather long name here" }),
        small(),
        small({ text: "charging", dot: "good" }),
      ]),
    ],
    { width: 460, height: 430 },
    [
      "1 | 2 | 307 116",
      "0/0/2 gap 6 hidden 24: table 6/1x6x27=196 ; table 5/1x5x27=151 ; tiles 27 1(1x1)",
      "1/0/1 gap 6 hidden 0: figure 0 287 34 alone",
      "1/1/1 gap 6 hidden 0: figure 0 30 26 ; tiles 36 2(1x1,2x1)",
    ],
  ],
  [
    "dots and texts",
    [
      values([small({ text: "charging", dot: "good" }), dot()], ""),
      values([small({ text: "charging", dot: "good" })]),
    ],
    { width: 300, height: 900 },
    [
      "1.5 | 1 | 313 279",
      "0/0/1 gap 14 hidden 0: tiles 52 2(0x2) ; tiles 44 2(1x2)",
      "0/1/1 gap 14 hidden 0: tiles 52 1(0x1)",
    ],
  ],
  [
    "four on a large display",
    [
      values([prose("medium long text"), prose("medium long text")]),
      values([small({ text: "charging", dot: "good" }), listField("", entries(12)), graph()]),
      values([listField("", entries(5)), bar(), prose("medium long text")]),
      values([small(), graph()], ""),
    ],
    { width: 780, height: 900 },
    [
      "1.2 | 1 | 78 351 195 105",
      "0/0/1 gap 14 hidden 0: figure 0 32 28 || tiles 34 1(1x1)",
      "0/1/1 gap 6 hidden 2: table 10/1x10x27=306 || line 2 18, plot 2 246 ; tiles 34 1(0x1)",
      "0/2/1 gap 14 hidden 0: table 5/1x5x27=151 || line 1 18, bar 1 9 ; tiles 52 1(2x1)",
      "0/3/1 gap 14 hidden 0: figure 0 50 44 || line 1 18, plot 1 64",
    ],
  ],
  [
    "wide and low",
    [
      values([bar(), listField("", entries(12)), small(), bar(), dot()]),
      values(
        [
          small(),
          small({ text: "charging", dot: "good" }),
          dot(),
          small({ label: "", text: "1,234 kWh" }),
          small(),
        ],
        "",
      ),
    ],
    { width: 1400, height: 90 },
    [
      "1 | 2 | 90",
      "0/0/1 gap 14 hidden 14: line 0 18, bar 0 9 || table 1/1x1x43=43",
      "1/0/1 gap 6 hidden 0: figure 0 30 26 ; tiles 34 2(1x1,2x1) || tiles 52 2(3x1,4x1)",
    ],
  ],
  [
    "four untitled and titled, no room for all",
    [
      values([listField("Disks", entries(12)), small({ text: "", dot: "good", label: "Grid" })], ""),
      values([small({ label: "A rather long name here" }), small()]),
      values([small(), listField("", entries(30, { labels: LABELS, show: "tiles" }))], ""),
      values([graph()]),
    ],
    { width: 240, height: 600 },
    [
      "1 | 1 | 131 114 217 117",
      "0/0/1 gap 6 hidden 10: heading 18 +10, table 2/1x2x27=58 ; tiles 26 1(1x1)",
      "0/1/1 gap 6 hidden 0: figure 0 30 26 ; tiles 34 1(1x1)",
      "0/2/1 gap 6 hidden 29: line 0 18 ; boxes 1/1x149=149 cells 4",
      "0/3/1 gap 14 hidden 0: figure 0 30 26, plot 0 40",
    ],
  ],
  [
    "a list beside a value",
    [
      values([listField("", entries(2)), small()], ""),
      values([small({ text: "", dot: "good", label: "A rather long name here" })], ""),
    ],
    { width: 300, height: 430 },
    [
      "1.65 | 1 | 182 70",
      "0/0/1 gap 14 hidden 0: table 2/1x2x43=90 ; tiles 52 1(1x1)",
      "0/1/1 gap 14 hidden 0: tiles 44 1(0x1)",
    ],
  ],
  [
    "untitled, no room for all",
    [values([bar(), small()], "")],
    { width: 380, height: 70 },
    ["1 | 1 | 74", "0/0/1 gap 14 hidden 1: line 0 18, bar 0 9"],
  ],
  [
    "three with a short list",
    [
      values([small(), listField("", entries(2, { labels: LABELS })), small()], ""),
      values([dot(), small()]),
      values([small({ label: "", text: "1,234 kWh" })]),
    ],
    { width: 780, height: 400 },
    [
      "1.65 | 2 | 110 124",
      "0/0/2 gap 7 hidden 0: figure 0 50 44 ; table 2/1x2x43=104 ; tiles 52 1(2x1)",
      "1/0/1 gap 14 hidden 0: tiles 52 2(0x1,1x1)",
      "1/1/1 gap 6 hidden 0: figure 0 80 36 alone",
    ],
  ],
  [
    "boxes below a graph",
    [values([graph(), listField("", entries(3, { labels: LABELS, show: "tiles" }))])],
    { width: 600, height: 130 },
    ["1 | 1 | 130", "0/0/1 gap 14 hidden 1: line 0 18, plot 0 65 || boxes 2/2x86=86 cells 3"],
  ],
  [
    "boxes with two attributes",
    [list(30, { labels: LABELS.slice(0, 2), show: "tiles", rows: alike(30, "A", "21.5 °C", 2) })],
    { width: 780, height: 234 },
    ["1 | 1 | 234", "0/0/1 gap 14 hidden 15: boxes 15/5x59=189 cells 2"],
  ],
  [
    "a table and boxes on a large display",
    [
      values([listField("Rooms", entries(12)), small()], ""),
      values(
        [graph(), listField("Disks", entries(7, { labels: LABELS.slice(0, 1), show: "tiles" })), small()],
        "",
      ),
    ],
    { width: 1000, height: 600 },
    [
      "1.5 | 2 | 400",
      "0/0/1 gap 6 hidden 2: heading 18 +2, table 10/1x10x28=316 ; tiles 37 1(1x1)",
      "1/0/1 gap 6 hidden 0: figure 0 30 26, plot 0 127 ; heading 18 +0, boxes 7/3x47=153 cells 1 ; tiles 34 1(2x1)",
    ],
  ],
];

describe("planBoard: the exact plan", () => {
  it.each(PLANS)("%s", (_name, cards, room, expected) => {
    expect(describePlan(plan(cards, room))).toEqual(expected);
  });
});

describe("planBoard: the widths of a table", () => {
  it.each<[string, EntriesView, Room, object]>([
    [
      "gives what is left to the first long texts",
      entries(5, { labels: LABELS, rows: alike(5, "Kitchen", "charging slowly", 4) }),
      { width: 460, height: 270 },
      { columns: 1, head: true, widths: [91, 84, 84, 84], width: 434, hasNote: false, cut: 0 },
    ],
    [
      "leaves out attributes for the names, and has room to say so",
      entries(5, { labels: LABELS, rows: alike(5, "A longer name of a room", "charging slowly", 4) }),
      { width: 240, height: 270 },
      { columns: 1, head: true, widths: [97], width: 214, hasNote: true, cut: 3 },
    ],
    [
      "puts short entries side by side",
      entries(12, { labels: ["Used"], rows: alike(12, "Kitchen", "charging slowly", 1) }),
      { width: 380, height: 270 },
      { columns: 2, head: true, widths: [97], width: expect.closeTo(150.73), hasNote: false, cut: 0 },
    ],
    [
      "needs the whole width for a bar",
      entries(12, { labels: LABELS }),
      { width: 700, height: 110 },
      {
        columns: 3,
        head: true,
        widths: [27, 29, 29, 40],
        width: expect.closeTo(212.67),
        hasNote: false,
        cut: 0,
      },
    ],
  ])("%s", (_name, view, room, expected) => {
    const [card] = plan([values([listField("", view)], "Disks")], room).cards;
    expect(blockOf(card, "table")).toMatchObject(expected);
  });
});

describe("boardOf", () => {
  it.each([
    [320, 480, 296, 416, false],
    [480, 320, 456, 256, true],
    [600, 480, 456, 320, true],
    [800, 2560, 376, 1200, false],
  ])("leaves the room below the header of %i x %i", (width, height, roomWidth, roomHeight, landscape) => {
    const board = boardOf(width, height);
    expect(board.room.width).toBeCloseTo(roomWidth);
    expect(board.room.height).toBeCloseTo(roomHeight);
    expect(board.landscape).toBe(landscape);
  });

  it("puts cards side by side only from a display on that is a quarter wider than high", () => {
    expect([480, 599, 600].map((width) => boardOf(width, 480).landscape)).toEqual([false, false, true]);
  });
});

/**
 * The height a column takes in its card.
 * @param sections its sections
 * @param gap the space between two of them
 * @returns the height
 */
const columnHeight = (sections: CardPlan["columns"][number], gap: number): number =>
  sections
    .map(({ blocks }) => blocks.reduce((total, { height }) => total + height, 0) + 3 * (blocks.length - 1))
    .reduce((total, height) => total + height, 0) +
  gap * (sections.length - 1);

/**
 * What the plan promises: nothing is cut. The rows fit the room, and each card holds its columns.
 * @param cards the cards
 * @param width the width of the display
 * @param height its height
 * @returns what does not fit, empty when all does
 */
function cutCards(cards: CardView[], width: number, height: number): string[] {
  const { room, landscape } = boardOf(width, height);
  const { rows, scale, cards: plans } = planBoard(cards, room, landscape);
  const total = rows.reduce((sum, row) => sum + row, 0) + CARD_GAP * (rows.length - 1);
  const tooHigh = total > room.height / scale + 0.01 ? [`rows: ${total}`] : [];
  return [
    ...tooHigh,
    ...plans.flatMap((card, index) => {
      const spanned = rows.slice(card.row, card.row + card.rowSpan);
      const own = spanned.reduce((sum, row) => sum + row, 0) + CARD_GAP * (spanned.length - 1);
      const isTitled = cards[index]?.title !== "" || card.more > 0;
      const inner = own - 20 - (isTitled ? 24 : 0);
      return card.columns
        .map((sections) => columnHeight(sections, card.gap))
        .filter((used) => used > inner + 1)
        .map((used) => `card ${index}: ${used} in ${inner}`);
    }),
  ];
}

describe("planBoard with more lists than there is room for", () => {
  const LOOKS: readonly [string, Partial<EntriesView>][] = [
    ["tables", NO_BARS(40)],
    ["tables with bars", {}],
    ["boxes", { show: "tiles", ...NO_BARS(40) }],
    ["boxes with bars", { show: "tiles" }],
  ];

  it.each(LOOKS)("fits four cards with %s on the small display", (_name, look) => {
    const cards = [0, 1, 2, 3].map((at) => values([listField("Disks", entries(40, look))], `Server ${at}`));
    expect(cutCards(cards, 320, 480)).toEqual([]);
    expect(cutCards(cards, 480, 320)).toEqual([]);
  });

  it.each(LOOKS)("shows an entry of %s without any name on the card", (_name, look) => {
    const unnamed = values([listField("", entries(40, look))], "");
    const power = values([graph()], "Power");
    for (const [width, height] of [
      [320, 480],
      [480, 320],
    ] as const) {
      expect(cutCards([unnamed, power, power, power], width, height)).toEqual([]);
      expect(cutCards([power, unnamed, values([bar(), bar(), bar()]), power], width, height)).toEqual([]);
    }
  });

  it("leaves the names of the lists where they fit", () => {
    const [card] = plan([list(40), values([listField("Disks", entries(40))], "Server")], {
      width: 460,
      height: 1860,
    }).cards.slice(1);
    expect(typesOf(card)).toContain("heading");
  });
});

const bare = (changes: Partial<FieldView> = {}): FieldView => small({ label: "", text: "", ...changes });
const cardOf = (fields: FieldView[], title = ""): CardView => values(fields, title);
const single = (): CardView => cardOf([bare({ text: "1" })]);
const plot = (): FieldView => bare({ visual: { form: "plot", line: "", area: "", axis: ["2", "1", "0"] } });
const strip = (): FieldView => bare({ text: "7", visual: { form: "bar", fill: 5, segmented: false } });
// A list with one attribute "ab" and a "1" for every entry.
const rowsList = (total: number, label = ""): FieldView =>
  listField(
    label,
    entries(total, {
      labels: ["ab"],
      rows: Array.from({ length: total }, () => ({ name: "Load", cells: [bare({ text: "1" })] })),
    }),
  );
const planAt = (cards: CardView[], width: number, height: number, landscape = false): BoardPlan =>
  planBoard(cards, { width, height }, landscape);

describe("planBoard: the limits", () => {
  it("does not divide cards that do not fill the columns", () => {
    const five = Array.from({ length: 5 }, single);
    expect(planBoard(five, { width: 900, height: 500 }, true, 2).columns).toBe(1);
  });

  it("stands two cards side by side from a width of 150 inside each", () => {
    expect(planBoard([single(), single()], { width: 359, height: 185 }, false, 2).columns).toBe(2);
    expect(planBoard([single(), single()], { width: 358, height: 185 }, false, 2).columns).toBe(1);
  });

  it("does not take a larger text that cuts the name beside a long text that should be large", () => {
    const view = bare({ label: "n".repeat(26), text: "x".repeat(10), prose: true, size: "large" });
    expect(planAt([cardOf([view])], 656, 1498, true).scale).toBe(1.65);
  });

  it("counts a value with a dot among the tiles of a narrow card", () => {
    const states = bare({
      dot: "good",
      visual: { form: "states", track: { points: [], end: 0, spanMs: 1, gapMs: 1 } },
    });
    expect(planAt([cardOf([states, bare()])], 149, 783, true).scale).toBe(1);
  });

  it("takes a card with a list of exactly the least width for a larger text", () => {
    expect(planAt([cardOf([rowsList(3, "A")])], 264, 210).scale).toBe(1.5);
  });

  it("takes a text size with which the cards are exactly as high as the room", () => {
    expect(planAt([cardOf([rowsList(3, "A")])], 300, 114).scale).toBe(1.2);
  });

  it("keeps three tiles in a row when the cards need half of the height", () => {
    expect(planAt([cardOf([rowsList(3, "A")])], 339, 285).scale).toBe(1.5);
  });

  it("keeps the names of lists when the page is exactly as high as the room", () => {
    const [only] = planAt([cardOf([rowsList(5, "Rooms")], "T")], 170, 97).cards;
    expect(blocksOf(only).map(({ type }) => type)).toEqual(["heading", "table"]);
  });

  it("gives up the names of the lists only on cards with a title", () => {
    const [only] = planAt([cardOf([rowsList(5, "Rooms")])], 170, 40).cards;
    expect(blocksOf(only).map(({ type }) => type)).toEqual(["heading", "table"]);
  });

  it("keeps the names of single values when the lists give up theirs", () => {
    const named = bare({ label: "n".repeat(20), text: "42 W" });
    const cards = [cardOf([named, named, rowsList(5, "Rooms")], "T"), cardOf([rowsList(3, "A")], "U")];
    expect(blocksOf(planAt(cards, 170, 163).cards[0])).toMatchObject([{ type: "figure", height: 30 }]);
  });

  it("uses the room that is not needed when the rows are too high", () => {
    const mixed = [
      cardOf([bare({ text: "1" }), rowsList(20)]),
      cardOf([plot(), bare({ text: "2" })]),
      cardOf([strip()]),
    ];
    expect(planAt(mixed, 300, 319).rows).toEqual([121, 116, 67]);
    expect(planAt(mixed, 170, 273).rows).toEqual([100, 109, 50]);
  });

  it("counts only the cards of a row for what the row shows", () => {
    const three = [cardOf([rowsList(20)]), cardOf([rowsList(20)]), cardOf([rowsList(20)])];
    expect(planAt(three, 170, 464).rows).toEqual([166, 142, 142]);
  });

  it("shows everything when the rows fill the room exactly", () => {
    expect(planAt([cardOf([rowsList(5, "Rooms")], "T"), single()], 170, 242).rows).toEqual([185, 50]);
  });

  it("does not grant a wish that makes a page higher that is too high already", () => {
    const wanted = cardOf([bare({ text: "x", size: "large" })]);
    expect(planAt([single(), wanted, cardOf([plot()])], 170, 30, true).rows).toEqual([38, 38, 69]);
  });

  it("grants the wishes one by one when not all of them go together", () => {
    const first = [bare({ text: "123456" }), bare({ text: "42 W", size: "large" }), strip()];
    const cards = [
      { ...cardOf(first), wide: true },
      cardOf([rowsList(6)]),
      cardOf([bare({ text: "9" }), bare({ text: "9", size: "large" })]),
    ];
    const typesOfFirst = (columns?: number) =>
      blocksOf(planBoard(cards, { width: 170, height: 262 }, false, columns).cards[0]).map(
        ({ type }) => type,
      );
    expect(typesOfFirst()).toEqual(["line", "figure"]);
    expect(typesOfFirst(2)).toEqual(["line", "line", "bar"]);
  });
});
