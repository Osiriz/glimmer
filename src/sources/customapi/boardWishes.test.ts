import { describe, expect, it } from "vitest";
import { planBoard } from "./board";
import type { BoardPlan, Room } from "./board";
import { isShownLarge } from "./boardCard";
import type { CardPlan } from "./boardCard";
import type { CardView, FieldView } from "./view";

const SMALL: Room = { width: 300, height: 270 };
const LARGE: Room = { width: 1000, height: 500 };

const field = (changes: Partial<FieldView> = {}): FieldView => ({
  label: "Load",
  text: "42 W",
  level: "normal",
  dot: null,
  visual: null,
  prose: false,
  entries: null,
  ...changes,
});
const card = (fields: FieldView[], changes: Partial<CardView> = {}): CardView => ({
  title: "Server",
  fields,
  ...changes,
});
const wide = (fields: FieldView[] = [field()]): CardView => card(fields, { wide: true });
const list = (total: number): FieldView =>
  field({
    text: "",
    entries: {
      show: "table",
      chart: null,
      labels: [""],
      total,
      rows: Array.from({ length: total }, () => ({ name: "Disk", cells: [field()] })),
      note: "",
    },
  });
const shown = (content: CardPlan): number =>
  Math.max(...blocksOf(content).map((block) => ("shown" in block ? block.shown : 0)));
const plan = (cards: CardView[], room = LARGE, columns?: number): BoardPlan =>
  planBoard(cards, room, room.width > room.height, columns);
const only = (fields: FieldView[], room = LARGE): CardPlan => plan([card(fields)], room).cards[0] as CardPlan;
const blocksOf = ({ columns }: CardPlan) => columns.flat().flatMap(({ blocks }) => blocks);
const placesOf = ({ cards }: BoardPlan): number[][] =>
  cards.map(({ column, row, rowSpan, columnSpan }) => [column, row, rowSpan, columnSpan]);
const largeOf = (content: CardPlan, count: number): boolean[] =>
  Array.from({ length: count }, (_value, index) => isShownLarge(content, index));

describe("the size of a value", () => {
  it("is large for the first value unless something else is wished", () => {
    expect(largeOf(only([field(), field()]), 2)).toEqual([true, false]);
    expect(largeOf(only([field({ size: "small" }), field()]), 2)).toEqual([false, false]);
    expect(largeOf(only([field({ size: "small" }), field({ size: "large" })]), 2)).toEqual([false, true]);
    expect(largeOf(only([field(), field({ size: "large" })]), 2)).toEqual([true, true]);
  });

  it("makes a small first value a tile, also when it is the only one", () => {
    expect(blocksOf(only([field({ size: "small" }), field()]))).toMatchObject([
      { type: "tiles", tiles: [{ field: 0 }, { field: 1 }] },
    ]);
    expect(blocksOf(only([field({ size: "small" })]))).toMatchObject([{ type: "tiles" }]);
  });

  it("works for a state and a short text, which are small otherwise", () => {
    const state = field({ text: "Online", dot: "good" });
    expect(largeOf(only([state]), 1)).toEqual([false]);
    expect(largeOf(only([{ ...state, size: "large" }]), 1)).toEqual([true]);
    const text = field({ text: "Idle", prose: true });
    expect(blocksOf(only([{ ...text, size: "large" }]))).toMatchObject([{ type: "figure", alone: true }]);
  });

  it("stands above what is drawn for the value", () => {
    const visual = { form: "bar", fill: 40, segmented: false } as const;
    expect(blocksOf(only([field(), field({ visual, size: "large" })])).map(({ type }) => type)).toEqual([
      "figure",
      "figure",
      "bar",
    ]);
  });

  it("shares the height that is left between all large values", () => {
    const sizes = blocksOf(only([field(), field({ size: "large" })], { width: 300, height: 130 })).map(
      (block) => (block.type === "figure" ? block.size : 0),
    );
    expect(sizes[0]).toBeGreaterThan(26);
    expect(sizes[1]).toBe(sizes[0]);
  });

  it("changes nothing for a ring, a list and a dot without a text", () => {
    const visual = { form: "ring", fill: 40, lines: ["40%"] } as const;
    const others = [field({ visual }), field({ text: "", dot: "good" }), list(3)];
    expect(only([field(), ...others.map((each) => ({ ...each, size: "large" as const }))])).toEqual(
      only([field(), ...others]),
    );
  });
});

describe("a wish without room", () => {
  it("is withdrawn when a value would be lost", () => {
    const fields = Array.from({ length: 8 }, () => field({ size: "large" }));
    const asked = only(fields, { width: 300, height: 230 });
    expect(asked.dropped).toBe(0);
    const large = largeOf(asked, 8);
    // As many of them as fit, the first ones.
    expect(large[0]).toBe(true);
    expect(large.at(-1)).toBe(false);
  });

  it("is withdrawn when a small first value would be the one that is lost", () => {
    // A tile stands behind the bars, where the room ends.
    const visual = { form: "bar", fill: 40, segmented: false } as const;
    const bars = Array.from({ length: 5 }, () => field({ visual }));
    const asked = (height: number, size?: "small"): CardPlan =>
      only([field({ size }), ...bars], { width: 300, height });
    expect(asked(250).dropped).toBe(0);
    expect(asked(250, "small")).toEqual(asked(250));
    // Also when others are lost anyway: the first one says the most.
    expect(asked(190).dropped).toBeGreaterThan(0);
    expect(asked(190, "small")).toEqual(asked(190));
    expect(asked(330, "small")).not.toEqual(asked(330));
  });

  it("is withdrawn when the text is too wide", () => {
    const long = field({ text: "a long message ".repeat(12), prose: true });
    expect(only([field(), { ...long, size: "large" }])).toEqual(only([field(), long]));
  });

  it("may take the room of some entries of a list, but not of most", () => {
    const large = field({ size: "large" });
    const usual = only([field(), field(), field(), list(40)], SMALL);
    const asked = only([large, large, large, list(40)], SMALL);
    expect(largeOf(asked, 3)).toEqual([true, true, true]);
    expect(shown(asked)).toBeLessThan(shown(usual));
    expect(shown(asked)).toBeGreaterThanOrEqual(shown(usual) / 2);
    const many = Array.from({ length: 6 }, () => large);
    const crowded = only([...many, list(40)], SMALL);
    expect(shown(crowded)).toBeGreaterThan(0);
    expect(largeOf(crowded, 6)).toContain(false);
  });
});

describe("a card over the whole width", () => {
  it("has a row of its own, the others stand side by side", () => {
    expect(placesOf(plan([wide(), card([field()]), card([field()])]))).toEqual([
      [0, 0, 1, 2],
      [0, 1, 1, 1],
      [1, 1, 1, 1],
    ]);
    expect(placesOf(plan([card([field()]), card([field()]), wide()]))).toEqual([
      [0, 0, 1, 1],
      [1, 0, 1, 1],
      [0, 1, 1, 2],
    ]);
  });

  it("leaves no hole beside a single card", () => {
    expect(placesOf(plan([card([field()]), wide(), card([field()])]))).toEqual([
      [0, 0, 1, 1],
      [0, 1, 1, 1],
      [0, 2, 1, 1],
    ]);
  });

  it("stands above three cards, the first of them as high as the other two", () => {
    const three = [card([field()]), card([field()]), card([field()])];
    expect(placesOf(plan([wide(), ...three], LARGE, 2))).toEqual([
      [0, 0, 1, 2],
      [0, 1, 2, 1],
      [1, 1, 1, 1],
      [1, 2, 1, 1],
    ]);
  });

  it("is as high as it needs, also beside a card over two rows", () => {
    const high = card(
      Array.from({ length: 6 }, () => field({ visual: { form: "bar", fill: 4, segmented: false } })),
    );
    const { rows, cards, scale } = plan([wide(), high, card([field()]), card([field()])], LARGE, 2);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toBeLessThan((rows[1] as number) + (rows[2] as number));
    expect(rows.reduce((total, row) => total + row, 14)).toBeLessThanOrEqual(LARGE.height / scale);
    expect(cards.map(({ dropped }) => dropped)).toEqual([0, 0, 0, 0]);
  });
});

describe("a number of columns", () => {
  const two = [card([field()]), card([field()])];
  it("is kept", () => {
    expect(plan(two, LARGE, 1).columns).toBe(1);
    expect(plan(two, LARGE, 2).columns).toBe(2);
    expect(plan([...two, ...two], LARGE, 2).columns).toBe(2);
  });

  it("is withdrawn when the columns are too narrow or not possible", () => {
    const narrow = { width: 300, height: 430 };
    expect(plan(two, narrow, 2)).toEqual(plan(two, narrow));
    expect(plan([card([field()])], LARGE, 2)).toEqual(plan([card([field()])]));
    // The whole width comes first.
    const asked = [card([field()]), wide(), card([field()])];
    expect(plan(asked, LARGE, 2)).toEqual(plan(asked));
  });

  it("does not take the other wishes with it", () => {
    const large = card([field(), field({ size: "large" })]);
    const { columns, cards } = plan([large, large], { width: 300, height: 430 }, 2);
    expect(columns).toBe(1);
    expect(largeOf(cards[1] as CardPlan, 2)).toEqual([true, true]);
  });
});
