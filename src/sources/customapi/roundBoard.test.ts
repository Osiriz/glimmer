import { describe, expect, it } from "vitest";
import { planBoard } from "./board";
import type { Room } from "./board";
import type { CardPlan } from "./boardCard";
import { CARD_PAD_Y } from "./boardCard";
import { CHAR } from "./boardPlan";
import type { BlockPlan } from "./boardPlan";
import type { CardView, EntriesView, FieldView } from "./view";
import { PLAIN_FIGURE } from "./constants";
import { planRound } from "./roundBoard";
import type { RoundBoard } from "./roundBoard";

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
const ring = (text: string, changes: Partial<FieldView> = {}): FieldView =>
  small({ label: "Battery", text, visual: { form: "ring", fill: 42, lines: [text, "%"] }, ...changes });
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
const list = (total: number, changes: Partial<EntriesView> = {}, title = "Rooms"): CardView =>
  values([listField("", entries(total, changes))], title);
// Entries as columns, with names of a length that only a wide shape shows complete.
const chartEntries = (total: number, name: number, value: number): EntriesView => ({
  show: "chart",
  chart: { cell: 0, numbers: [], format: PLAIN_FIGURE.format, min: null, max: null },
  labels: [""],
  total,
  rows: Array.from({ length: total }, () => ({
    name: "n".repeat(name),
    cells: [small({ text: "1".repeat(value), visual: { form: "bar", fill: 50, segmented: false } })],
  })),
  note: "",
});
const history = (): FieldView =>
  small({
    label: "Uptime",
    visual: {
      form: "history",
      track: {
        points: Array.from(
          { length: 20 },
          (_point, index) => [index * 60_000, 100 + index * 10, "normal"] as const,
        ),
        end: 20 * 60_000,
        spanMs: 20 * 60_000,
        gapMs: 500,
      },
      axis: ["1 h", "30 m", "0"],
    },
  });

const blocksOf = (card: CardPlan | undefined): BlockPlan[] =>
  (card?.columns ?? []).flat().flatMap(({ blocks }) => [...blocks]);
const shownFields = (card: CardPlan): number[] => {
  const fields = blocksOf(card).flatMap((block) => {
    if (block.type === "tiles") return block.tiles.map((tile) => tile.field);
    if (block.type === "rings") return [...block.fields];
    return "field" in block ? [block.field] : [];
  });
  return [...new Set(fields)].toSorted((a, b) => a - b);
};
const heightsOf = (plan: CardPlan, types: readonly string[]): number[] =>
  blocksOf(plan).flatMap((block) => (types.includes(block.type) ? [block.height] : []));
/** Adds the heights of the blocks of a plan.
 *
 * @param plan The plan of a card.
 * @returns The sum of the block heights.
 */
const totalOf = (plan: CardPlan): number => blocksOf(plan).reduce((total, block) => total + block.height, 0);
const finite = (board: RoundBoard): boolean =>
  [board.zoom, board.left, board.top, board.width, board.height].every(Number.isFinite);

/** Says whether a name of the columns of a chart is cut, as roundBoard counts it.
 *
 * @param plan The plan of the card.
 * @param card The view of the card.
 * @param width The width of the plan.
 * @returns Whether a chart column name is cut.
 */
const cutNames = (plan: CardPlan, card: CardView, width: number): boolean =>
  blocksOf(plan).some(
    (block) =>
      block.type === "chart" &&
      block.every === 1 &&
      ((card.fields[block.field]?.entries?.rows.slice(0, block.shown) ?? []).some(
        ({ name }) => name.length * CHAR.label > width / block.shown,
      ) as boolean),
  );
/** Says whether the prose text of a card is cut, as roundBoard counts it.
 *
 * @param plan The plan of the card.
 * @param card The view of the card.
 * @param width The width of the plan.
 * @returns Whether the prose text is cut.
 */
const cutProse = (plan: CardPlan, card: CardView, width: number): boolean =>
  blocksOf(plan).some((block) => {
    if (block.type !== "prose") return false;
    const length = card.fields[block.field]?.text.length ?? 0;
    return length * CHAR.prose > block.lines * width;
  });

// The rooms of the shapes, from the numbers in the plan: radius 226 at a zoom of planning of 1.46, the padding of the
// panel left and right, the padding above and below and the line of the title with its distance.
const ANGLES = [25, 28, 31, 34, 37, 40, 43, 46, 49, 52, 55, 58] as const;
const PLAN_ZOOM = 1.46;
const PAD_X = 26;
const TITLE = 18 + 6;
const roomOf = (angle: number, title: string): Room => {
  const turn = (angle * Math.PI) / 180;
  const radius = 226 / PLAN_ZOOM;
  return {
    width: 2 * radius * Math.cos(turn) + PAD_X,
    height: 2 * radius * Math.sin(turn) + CARD_PAD_Y + (title === "" ? 0 : TITLE),
  };
};
const sum = (rows: readonly number[]): number => rows.reduce((total, each) => total + each, 0);
/** The shapes whose card has the size of the board: the one that planRound has planned the section for.
 *
 * @param card The view of the card.
 * @param board The board that planRound returned.
 * @returns The angles and plans whose planned size matches the board.
 */
const matches = (card: CardView, board: RoundBoard) =>
  ANGLES.flatMap((angle) => {
    const room = roomOf(angle, card.title);
    const { scale, rows, cards } = planBoard([{ ...card, wide: false }], room, false);
    const width = room.width / scale;
    return Math.abs(width - board.width) < 1e-6 && Math.abs(sum(rows) - board.height) < 1e-6
      ? [{ angle, plan: cards[0] as CardPlan, width }]
      : [];
  });

const EXAMPLES: readonly [string, CardView][] = [
  ["Rooms", list(10)],
  [
    "Greenhouse",
    values([bar(), bar(), prose("The greenhouse is warm and the windows are open."), small()], "Greenhouse"),
  ],
  ["Solar", values([graph(), bar(), graph(), bar(), small(), dot()], "Solar")],
  ["Server", values([history(), small(), dot()], "Server")],
  ["Storage", values([graph(), ring("70"), ring("12")], "Storage")],
  ["Pump", values([small({ text: "88 W", label: "Pump" })], "Pump")],
  ["Reports", list(6, { labels: ["Load", "Grid"] }, "Reports")],
  [
    "Today",
    values([small({ label: "Sunrise", text: "6:12" }), small({ label: "Sunset", text: "20:44" })], "Today"),
  ],
  ["Pool", values([small(), small(), small({ text: "31 C" }), bar()], "Pool")],
  ["one value", values([small()], "")],
  ["one ring", values([ring("42")], "Battery")],
  ["three rings", values([ring("23"), ring("12", { label: "Tank" }), ring("8", { label: "Pool" })], "Rings")],
  ["rings and graph", values([graph(), ring("70"), ring("12")], "Hub")],
  ["one graph", values([graph()], "Grid")],
  ["columns", values([listField("", chartEntries(4, 7, 1))], "Hub")],
  ["long text", values([prose(LONG)], "Note")],
  ["table of 40 rows", list(40)],
  [
    "eight values, names of 40 characters",
    values(
      Array.from({ length: 8 }, () => small({ label: "n".repeat(40) })),
      "All",
    ),
  ],
  [
    "huge section",
    values(
      [graph(), bar(), listField("", entries(40, { labels: ["Load", "Grid"] })), prose(LONG), small(), dot()],
      "Giant",
    ),
  ],
  [
    "two long tables",
    values(
      [
        listField("", entries(40, { labels: ["".repeat(20), "1".repeat(12)] })),
        listField("", entries(40, { labels: ["".repeat(20), "1".repeat(12)] })),
      ],
      "Giant",
    ),
  ],
];

describe("planRound", () => {
  it.each(EXAMPLES)("%s: places it in the circle at a readable size", (_name, card) => {
    const board = planRound(card);
    expect(finite(board)).toBe(true);
    expect(board.zoom).toBeGreaterThanOrEqual(1.37);
    expect(board.zoom).toBeLessThanOrEqual(3);
    expect(board.zoom).toBeGreaterThan(0);
  });

  it("one value without a title: at the largest size, in the middle", () => {
    const board = planRound(values([small()], ""));
    expect(board.zoom).toBe(3);
    expect(Math.abs(board.left + (board.width / 2) * board.zoom - 240)).toBeLessThanOrEqual(1);
    expect(Math.abs(board.top + (board.height / 2) * board.zoom - 240)).toBeLessThanOrEqual(1);
  });

  it("a single value with a status dot is placed at a readable size", () => {
    const card = values([small({ text: "Running", dot: "good", size: "large" })], "");
    const board = planRound(card);
    expect(blocksOf(board.plan)).toMatchObject([{ type: "figure", alone: true }]);
    expect(board.zoom).toBeGreaterThanOrEqual(1.37);
    expect(shownFields(board.plan)).toStrictEqual([0]);
  });

  it("three rings stand side by side in one block", () => {
    const board = planRound(
      values([ring("23"), ring("12", { label: "Tank" }), ring("8", { label: "Pool" })], "Rings"),
    );
    const rings = blocksOf(board.plan).filter((block) => block.type === "rings");
    expect(rings).toHaveLength(1);
    expect(rings[0]?.type === "rings" && [...rings[0].fields]).toStrictEqual([0, 1, 2]);
  });

  it("rings below a chart take what the chart can spare; alone, each keeps its plan", () => {
    const card = values([listField("", chartEntries(4, 7, 1)), ring("70"), ring("12")], "Hub");
    const board = planRound(card);
    const same = matches(card, board);
    expect(same).toHaveLength(1);
    const base = same[0] as { plan: CardPlan };
    const total = totalOf(board.plan);
    // The rings are higher, the graph lower, and both together as high as before.
    expect(heightsOf(board.plan, ["rings"])[0]).toBeGreaterThan(heightsOf(base.plan, ["rings"])[0] as number);
    expect(heightsOf(board.plan, ["chart"])[0]).toBeLessThan(heightsOf(base.plan, ["chart"])[0] as number);
    expect(total).toBeCloseTo(totalOf(base.plan), 6);

    const ringsOnly = values([ring("70"), ring("12")], "Hub");
    const ringBoard = planRound(ringsOnly);
    const ringBase = matches(ringsOnly, ringBoard)[0] as { plan: CardPlan };
    expect(heightsOf(ringBoard.plan, ["rings"])).toStrictEqual(heightsOf(ringBase.plan, ["rings"]));
    expect(totalOf(ringBoard.plan)).toBeCloseTo(totalOf(ringBase.plan), 6);

    const graphOnly = values([graph()], "Grid");
    const graphBoard = planRound(graphOnly);
    const graphBase = matches(graphOnly, graphBoard)[0] as { plan: CardPlan };
    expect(heightsOf(graphBoard.plan, ["plot"])).toStrictEqual(heightsOf(graphBase.plan, ["plot"]));
    expect(totalOf(graphBoard.plan)).toBeCloseTo(totalOf(graphBase.plan), 6);
  });

  it("a table of 40 rows leaves rows out and stays readable; four short values keep all of theirs", () => {
    const table = planRound(list(40));
    expect(table.plan.more).toBeGreaterThan(0);
    expect(table.zoom).toBeGreaterThanOrEqual(1.37);

    const card = values(
      [small(), small({ label: "Grid" }), small({ label: "Sun" }), small({ label: "Wind" })],
      "",
    );
    const board = planRound(card);
    expect(board.plan.hidden).toBe(0);
    expect(board.plan.more).toBe(0);
    expect(board.plan.dropped).toBe(0);
    expect(shownFields(board.plan)).toStrictEqual([0, 1, 2, 3]);
  });

  it("a chart whose names fit only in a wide shape wins, and so does a prose text that fits only there", () => {
    const chart = values([listField("", chartEntries(4, 7, 1))], "Hub");
    const chartBoard = planRound(chart);
    expect(cutNames(chartBoard.plan, chart, chartBoard.width - PAD_X)).toBe(false);
    // Some narrower shape cuts the names: that is why the wide one wins.
    const chartCuts = ANGLES.some((angle) => {
      const room = roomOf(angle, chart.title);
      const { scale, cards } = planBoard([{ ...chart, wide: false }], room, false);
      return cutNames(cards[0] as CardPlan, chart, room.width / scale - PAD_X);
    });
    expect(chartCuts).toBe(true);

    const text = values(
      [prose("The greenhouse is warm and the windows are open. It will rain soon.")],
      "Note",
    );
    const textBoard = planRound(text);
    expect(cutProse(textBoard.plan, text, textBoard.width - PAD_X)).toBe(false);
    const textCuts = ANGLES.some((angle) => {
      const room = roomOf(angle, text.title);
      const { scale, cards } = planBoard([{ ...text, wide: false }], room, false);
      return cutProse(cards[0] as CardPlan, text, room.width / scale - PAD_X);
    });
    expect(textCuts).toBe(true);

    // A text that is too long everywhere: the shape with the largest text wins.
    const long = planRound(values([prose(LONG)], "Note"));
    expect(long.zoom).toBe(3);
    expect(cutProse(long.plan, values([prose(LONG)], "Note"), long.width - PAD_X)).toBe(true);
  });

  it("an empty title, a value with a dot, one without a name and one without any value each get a board", () => {
    const noTitle = planRound(values([small(), bar()], ""));
    expect(finite(noTitle)).toBe(true);
    expect(blocksOf(noTitle.plan).length).toBeGreaterThan(0);

    const withDot = planRound(values([small({ dot: "good" })], ""));
    expect(finite(withDot)).toBe(true);
    expect(shownFields(withDot.plan)).toStrictEqual([0]);

    const noName = planRound(values([small({ label: "" })], ""));
    expect(finite(noName)).toBe(true);
    expect(shownFields(noName.plan)).toStrictEqual([0]);

    const withoutValue = planRound(values([small({ label: "", text: "" })], ""));
    expect(finite(withoutValue)).toBe(true);
    expect(shownFields(withoutValue.plan)).toStrictEqual([0]);
  });

  it("a section that is far too full stays readable, by leaving content out", () => {
    for (const fields of [
      [graph(), bar(), listField("", entries(40, { labels: ["Load", "Grid"] })), prose(LONG), small(), dot()],
      [
        listField("", entries(40, { labels: ["Load".repeat(20), "1".repeat(12)] })),
        listField("", entries(40, { labels: ["Load".repeat(20), "1".repeat(12)] })),
      ],
      ...Array.from(
        { length: 4 },
        (_each, first) =>
          [
            listField("", entries(40, { labels: ["Load".repeat(20), "1".repeat(12)] })),
            listField("", entries(40, { labels: ["Load".repeat(20), "1".repeat(12)] })),
            listField("", entries(40, { labels: ["Load".repeat(20), "1".repeat(12)] })),
            listField(`T${first}`, entries(40, { labels: ["Load".repeat(20), "1".repeat(12)] })),
          ] as FieldView[],
      ),
    ] as FieldView[][]) {
      const board = planRound(values(fields, "Giant"));
      expect(finite(board)).toBe(true);
      expect(board.zoom).toBeGreaterThanOrEqual(1.37);
      // It fits by leaving entries and values out, never by shrinking below a readable size.
      expect(board.plan.hidden + board.plan.dropped).toBeGreaterThan(0);
    }
  });

  it("the number in a ring that is not written fits in it", () => {
    const board = planRound(
      values([ring("70"), ring("", { visual: { form: "ring", fill: 5, lines: [] } })], "Rings"),
    );
    expect(finite(board)).toBe(true);
    const rings = blocksOf(board.plan).filter((block) => block.type === "rings");
    expect(rings).toHaveLength(1);
    expect(rings[0]?.type === "rings" && [...rings[0].fields]).toStrictEqual([0, 1]);
  });
});
