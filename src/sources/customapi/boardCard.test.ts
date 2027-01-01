import { describe, expect, it } from "vitest";
import {
  areWishesMet,
  canBeLarge,
  firstHeight,
  growthWish,
  hasWantedSize,
  isRoomy,
  isShownLarge,
  keepsColumns,
  placeCard,
  stretchWish,
  worthOf,
} from "./boardCard";
import type { CardBox, CardPlan } from "./boardCard";
import type { BlockPlan } from "./boardPlan";
import { PLAIN_FIGURE } from "./constants";
import type { FieldView } from "./view";

const field = (changes: Partial<FieldView> = {}): FieldView => ({
  label: "",
  text: "42 W",
  level: "normal",
  dot: null,
  visual: null,
  prose: false,
  entries: null,
  ...changes,
});
const text = (length: number): string => "x".repeat(length);
const list = (total: number): FieldView =>
  field({
    text: "",
    entries: {
      show: "table",
      chart: null,
      labels: [""],
      total,
      rows: Array.from({ length: total }, () => ({ name: "Load", cells: [field()] })),
      note: "",
    },
  });
const boxOf = (width: number, fields: FieldView[], title = ""): CardBox => ({
  column: 0,
  row: 0,
  rowSpan: 1,
  columnSpan: 1,
  card: { title, fields },
  width,
});
const blocksOf = (box: CardBox, height = 400): BlockPlan[] =>
  placeCard(box, height)
    .columns.flat()
    .flatMap(({ blocks }) => [...blocks]);
const firstOf = (width: number, first: FieldView): BlockPlan | undefined =>
  blocksOf(boxOf(width, [first, field()]))[0];

const aloneAt = (height: number, label: string): object | undefined =>
  blocksOf(boxOf(300, [field({ label })]), height)[0];
const proseTypeOf = (length: number): string | undefined =>
  blocksOf(boxOf(100, [field(), field({ text: text(length), prose: true })]))[1]?.type;

// Three tiles side by side, each 96 wide with a space of 6 between them.
const spanOf = (changes: Partial<FieldView>): number | undefined => {
  const box = boxOf(300, [field(), field({ text: "1", ...changes }), field(), field()]);
  const block = blocksOf(box).find(({ type }) => type === "tiles");
  return block?.type === "tiles" ? block.tiles[0]?.span : undefined;
};

describe("the first value of a card", () => {
  it("is roomy up to exactly the width of the card", () => {
    expect(isRoomy(field({ text: text(10) }), 154)).toBe(true);
    expect(isRoomy(field({ text: text(10) }), 153)).toBe(false);
  });

  it("is a text over several lines only when it is one and takes most of the width", () => {
    const label = text(10);
    expect(firstOf(200, field({ label, text: text(12), prose: true }))).toMatchObject({ type: "prose" });
    expect(firstOf(200, field({ label, text: text(11), prose: true }))).toMatchObject({ size: 18 });
    expect(firstOf(200, field({ label, text: text(12) }))).toMatchObject({ type: "figure", size: 18 });
    expect(firstOf(160, field({ text: text(10), prose: true }))).toMatchObject({ type: "figure" });
  });

  it("stays without any room", () => {
    expect(blocksOf(boxOf(300, [field(), field()]), 5)).toMatchObject([{ field: 0 }]);
  });

  it("has a card for itself from a height of 60 on, larger without a name", () => {
    expect(aloneAt(60, "")).toMatchObject({ alone: true, size: 42 });
    expect(aloneAt(60, "Load")).toMatchObject({ alone: true, size: 30 });
    expect(aloneAt(59, "")).toMatchObject({ alone: false });
  });
});

const ring = field({ label: "Load", visual: { form: "ring", fill: 40, lines: ["40%"] } });
const ringsOf = (box: CardBox, height?: number): BlockPlan[] =>
  blocksOf(box, height).filter(({ type }) => type === "rings");

describe("the rings of a card", () => {
  it("stand side by side where the first one is, in rows of about the same number", () => {
    const fields = [field(), ring, field({ label: "Tile" }), ring];
    expect(blocksOf(boxOf(300, fields)).map(({ type }) => type)).toEqual(["figure", "rings", "tiles"]);
    expect(ringsOf(boxOf(300, fields))).toMatchObject([{ fields: [1, 3] }]);
    expect(ringsOf(boxOf(260, [ring, ring, ring, ring]))).toMatchObject([{ fields: [0, 1, 2, 3] }]);
    expect(ringsOf(boxOf(200, [ring, ring, ring, ring]))).toMatchObject([
      { fields: [0, 1] },
      { fields: [2, 3] },
    ]);
    expect(ringsOf(boxOf(30, [ring, ring]))).toHaveLength(2);
  });

  it("grow until they are as wide as their place, and leave the rest to a graph", () => {
    const [low] = ringsOf(boxOf(206, [ring, ring, field()]), 120);
    expect(low?.height).toBe(80);
    const [high] = ringsOf(boxOf(206, [ring, ring, field()]), 400);
    // Half of the width without the space between them, and the line of the names.
    expect(high?.height).toBe(118);
    // Without anything else on the card they stand in its middle.
    expect(ringsOf(boxOf(206, [ring, ring]), 400)[0]?.height).toBe(400);
    const plot = field({ visual: { form: "plot", line: "", area: "", axis: ["2", "1", "0"] } });
    const blocks = blocksOf(boxOf(206, [ring, ring, plot]), 400);
    const used = blocks.reduce((total, { height }) => total + height, 0);
    expect(blocks[0]?.height).toBe(118);
    expect(used).toBeGreaterThan(380);
    expect(used).toBeLessThanOrEqual(400);
  });
});

describe("the tiles of a card", () => {
  it.each<[string, Partial<FieldView>, number]>([
    ["a value that just fits", { text: text(10) }, 1],
    ["a longer value", { text: text(11) }, 2],
    ["a value that needs the padding of a third one", { text: text(24) }, 3],
    ["a value without a dot", { text: text(22) }, 2],
    ["the same value with a dot", { text: text(22), dot: "good" }, 3],
    ["a name that just fits", { label: text(11) }, 1],
    ["a longer name", { label: text(13) }, 2],
    ["a name that is cut", { label: text(60) }, 2],
    ["a name beside a dot", { label: text(11), text: "", dot: "good" }, 2],
  ])("makes %s as wide as it needs", (_name, changes, span) => {
    expect(spanOf(changes)).toBe(span);
  });

  it("writes a text below its name as soon as it is wider than the card", () => {
    expect([proseTypeOf(10), proseTypeOf(11)]).toEqual(["tiles", "prose"]);
  });
});

describe("the height and the worth of a card", () => {
  it("keeps a line to tell about other values, once", () => {
    expect(firstHeight(boxOf(300, [field()]))).toBe(38);
    expect(firstHeight(boxOf(300, [field(), field()]))).toBe(62);
    expect(firstHeight(boxOf(300, [field(), field()], "Solar"))).toBe(62);
  });

  it("counts a list without room as a missing value, not as missing entries", () => {
    // One value has no room, and two of the five entries.
    expect(worthOf(boxOf(300, [field(), field(), list(5)]), 100)).toBe(-97);
  });

  it("divides a wide card by the entries a list should show, not by the few it needs", () => {
    const bar = field({ visual: { form: "bar", fill: 5, segmented: false } });
    const { columns } = placeCard(boxOf(500, [list(12), bar, bar, bar]), 400);
    expect(columns.map((sections) => sections.length)).toEqual([1, 3]);
  });
});

const chart = (total: number): FieldView =>
  field({
    text: "",
    entries: {
      show: "chart",
      chart: { cell: 0, numbers: [], format: PLAIN_FIGURE.format, min: null, max: null },
      labels: [""],
      total,
      rows: Array.from({ length: total }, () => ({ name: "Mon", cells: [field({ text: "1" })] })),
      note: "",
    },
  });
const bar = field({ visual: { form: "bar", fill: 5, segmented: false } });

const sizeOf = (dot: FieldView["dot"]): number => {
  const [block] = blocksOf(boxOf(636, [field({ text: text(9), dot, size: "large" })]), 600);
  return block?.type === "figure" ? block.size : 0;
};

describe("the size of a value", () => {
  it("needs room for its dot as well", () => {
    const view = field({ text: text(5), dot: "good" });
    expect(isRoomy(view, 93)).toBe(true);
    expect(isRoomy(view, 92)).toBe(false);
  });

  it("cannot be large for a ring, which holds its number", () => {
    expect([ring, field()].map(canBeLarge)).toEqual([false, true]);
  });

  it("is not shown large when there was only room for the small one", () => {
    const wide = field({ text: text(10), size: "large" });
    expect(isShownLarge(placeCard(boxOf(100, [wide, field()]), 400), 0)).toBe(false);
    expect(isShownLarge(placeCard(boxOf(300, [wide, field()]), 400), 0)).toBe(true);
  });

  it("is small as wished only when the value has its own place", () => {
    const small = field({ size: "small" });
    const withBar: FieldView = { ...bar, size: "small" };
    expect(hasWantedSize(withBar, 0, placeCard(boxOf(300, [withBar]), 400))).toBe(true);
    const others: Pick<CardPlan, "columns"> = {
      columns: [[{ blocks: [{ type: "tiles", height: 34, columns: 1, tiles: [{ field: 1, span: 1 }] }] }]],
    };
    expect(hasWantedSize(small, 0, others)).toBe(false);
  });

  it("alone is smaller beside a dot", () => {
    expect(sizeOf("good")).toBeLessThan(sizeOf(null));
  });

  it("is a tile of the usual height without a text and a dot", () => {
    expect(blocksOf(boxOf(300, [field(), field({ text: "" })]))[1]).toMatchObject({ height: 52 });
  });

  it("stays beside a long name when a longer text is just narrow enough", () => {
    const label = text(20);
    expect(firstOf(220, field({ label, text: text(13), prose: true }))).toMatchObject({ type: "figure" });
    expect(blocksOf(boxOf(93, [field(), field({ text: text(10), prose: true })]))[1]?.type).toBe("tiles");
  });
});

const table = (
  shown: number,
  cut = 0,
): Pick<CardPlan, "columns" | "gap" | "hidden" | "more" | "dropped"> => ({
  columns: [
    [
      {
        blocks: [
          {
            type: "table",
            field: 0,
            height: 18,
            columns: 1,
            perColumn: shown,
            rowHeight: 18,
            head: false,
            widths: [],
            width: 100,
            cut,
            hasNote: false,
            shown,
          },
        ],
      },
    ],
  ],
  gap: 6,
  hidden: 0,
  more: 0,
  dropped: 0,
});

const both = (first: number, second: number) => {
  const [one] = table(first).columns[0]?.[0]?.blocks ?? [];
  const [other] = table(second).columns[0]?.[0]?.blocks ?? [];
  const blocks = [one as BlockPlan, { ...(other as BlockPlan), field: 1 } as BlockPlan];
  return { ...table(first), columns: [[{ blocks }]] };
};

describe("the wishes of a card", () => {
  const card = { title: "", fields: [list(4)] };

  it("are met while half of the entries of each list stay", () => {
    expect(areWishesMet(card, table(2), table(4))).toBe(true);
    expect(areWishesMet(card, table(1), table(4))).toBe(false);
  });

  it("look at each list on its own", () => {
    expect(areWishesMet({ title: "", fields: [list(10), list(10)] }, both(10, 1), both(10, 10))).toBe(false);
  });

  it("are not met when an attribute is lost", () => {
    expect(areWishesMet(card, table(4, 1), table(4))).toBe(false);
  });
});

describe("what a card can use", () => {
  it("is any height for a list drawn as columns", () => {
    expect(growthWish(boxOf(300, [chart(5)]))).toBe(Infinity);
    expect(growthWish(boxOf(300, [list(5)]))).toBe(0);
  });

  it("does not depend on how large it is drawn, for rings that stretch", () => {
    const box = boxOf(153, [ring]);
    expect(stretchWish(box, "least")).toBe(stretchWish(box, "all"));
  });

  it("keeps the columns of its lists in a larger text only when as many are shown", () => {
    const plot = field({ visual: { form: "plot", line: "", area: "", axis: ["2", "1", "0"] } });
    const card = { title: "", fields: [chart(30), plot] };
    expect(keepsColumns(card, 100, 400)).toBe(false);
    expect(keepsColumns(card, 400, 420)).toBe(true);
    // Wide enough for two columns of sections in both sizes.
    expect(keepsColumns(card, 600, 601)).toBe(true);
  });

  it("counts the title line of a first list that cannot show all entries only once", () => {
    const tiles = field({
      text: "",
      entries: {
        show: "tiles",
        chart: null,
        labels: [""],
        total: 6,
        rows: Array.from({ length: 6 }, () => ({ name: "Load", cells: [field()] })),
        note: "",
      },
    });
    expect(firstHeight(boxOf(249, [tiles, field()]))).toBe(82);
  });
});
