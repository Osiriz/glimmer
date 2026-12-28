import { describe, expect, it } from "vitest";
import { firstHeight, isRoomy, placeCard, worthOf } from "./boardCard";
import type { CardBox } from "./boardCard";
import type { BlockPlan } from "./boardPlan";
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
