/**
 * Places the lists of a card of the Custom API source: how wide the attributes are, how many entries stand below and
 * beside each other, and how the lists of a card share the height that is left. Without zod, because the card page
 * bundles this file.
 *
 * The heights are those of card.css: change both (card/markup.test.ts compares them).
 */

import {
  COLUMN_GAP,
  BLOCK_GAP,
  LINE_HEIGHT,
  TILE_GAP,
  CHAR,
  sum,
  columnsIn,
  section,
  stackedSections,
  hasGrowing,
} from "./boardPlan";
import type { BlockPlan, SectionPlan, Fit, Section } from "./boardPlan";
import { chartSection, isChart } from "./boardChart";
import type { CardView, EntriesView, ValueView } from "./view";

/** A row of a list, with and without a bar, and the space to the next one. */
const ROW_HEIGHT = 18;
const ROW_BAR_HEIGHT = 27;
const ROW_GAP = 4;

/** How much higher a row gets when there is room. */
const ROW_STRETCH = 1.6;
export const ROW_MIN_WIDTH = 200;

/** The least width of a table that stands beside another one. */
const SIDE_MIN_WIDTH = 72;

/** The entries a list shows, by how large it is drawn. */
const ROWS = { all: Infinity, wanted: 10, least: 2, compact: 1 } as const;

/** The same for `wanted` when they stand side by side, where more of them need little height. */
const ROWS_BESIDE = 16;

/** The names of the attributes above a table. */
const TABLE_HEAD = 14;

/** The space between two attributes. */
const CELL_GAP = 10;

/** The most an attribute gets before all of them have room, as pixels, and beside a name only, as a share. */
const CELL_WIDTH = 84;
const CELL_SHARE = 0.65;

/** The width of "+2 columns" above the names, which tells that attributes are missing. */
const NOTE_WIDTH = 64;

/** The space a table without bars adds to its names and to each attribute when there is room. */
const TABLE_AIR = 16;

/** The least width of a bar that stands in its own column, and of the name of an entry. */
const CELL_BAR_WIDTH = 44;
const ENTRY_NAME_WIDTH = 70;

/** The box of an entry: its padding, its name, a line per attribute and the bar below one. */
const BOX_PAD_Y = 8;
const BOX_NAME = 14;
const BOX_LINE = 16;
const BOX_BAR = 9;

/** The least width of a box with one attribute, and with more, which have their names beside them. */
const BOX_WIDTH = { one: 88, more: 128 } as const;

/** The room of an attribute in a table. */
interface CellSize {
  /** What it needs, a long text cut. */
  readonly least: number;
  /** What it needs for its longest text. */
  readonly full: number;
}

/**
 * The width of a value in a list.
 * @param view the value
 * @returns the width of its dot and its text
 */
const cellWidth = (view: ValueView): number =>
  (view.dot === null ? 0 : view.text === "" ? 9 : 14) + view.text.length * CHAR.prose;

/** What was measured of a list. The plan asks for it at every size it tries, and a list never changes. */
const sizesOf = new WeakMap<EntriesView, readonly CellSize[]>();
const barsOf = new WeakMap<EntriesView, readonly boolean[]>();
const namesOf = new WeakMap<EntriesView, number>();

/**
 * Measure a list once.
 * @param known what was measured before
 * @param list the list
 * @param measure measures it
 * @returns the measure
 */
function once<T>(known: WeakMap<EntriesView, T>, list: EntriesView, measure: (list: EntriesView) => T): T {
  const before = known.get(list);
  if (before !== undefined) return before;
  const measured = measure(list);
  known.set(list, measured);
  return measured;
}

/**
 * The widths the attributes of a list need.
 * @param list the list
 * @returns one per attribute
 */
function measureCells(list: EntriesView): CellSize[] {
  const ownBars = hasOwnBars(list);
  return list.labels.map((label, index) => {
    const cells = list.rows.flatMap(({ cells: each }) => each.slice(index, index + 1));
    const bar = ownBars && cells.some(({ visual }) => visual !== null) ? CELL_BAR_WIDTH : 0;
    const widest = Math.max(bar, label.length * CHAR.head, ...cells.map(cellWidth));
    const full = Math.ceil(widest);
    return { full, least: Math.min(full, CELL_WIDTH) };
  });
}

const cellSizes = (list: EntriesView): readonly CellSize[] => once(sizesOf, list, measureCells);

/**
 * Which attributes of a list are drawn with a bar.
 * @param list the list
 * @returns one answer per attribute
 */
const barColumns = (list: EntriesView): readonly boolean[] =>
  once(barsOf, list, ({ labels, rows }) =>
    labels.map((_label, index) => rows.some(({ cells }) => cells[index]?.visual != null)),
  );

/**
 * Whether each bar of a table stands in its own column. A single one goes over the whole row.
 * @param list the list
 * @returns true for more than one attribute with a bar
 */
export function hasOwnBars(list: EntriesView): boolean {
  return barColumns(list).filter(Boolean).length > 1;
}

/**
 * The width of the longest name of an entry.
 * @param list the list
 * @returns the width
 */
const longestName = (list: EntriesView): number =>
  once(namesOf, list, ({ rows }) => Math.max(0, ...rows.map(({ name }) => name.length * CHAR.prose)));

/**
 * The width the names of the entries should have at least.
 * @param list the list
 * @returns the width
 */
const nameWidth = (list: EntriesView): number => Math.min(ENTRY_NAME_WIDTH, longestName(list));

/**
 * The width attributes take in a row, each with the space before it.
 * @param widths their widths
 * @returns the width of all
 */
const cellsWidth = (widths: readonly number[]): number => sum(widths.map((each) => each + CELL_GAP));

/**
 * The width a table needs to show every attribute.
 * @param list the list
 * @returns the width
 */
const tableWidth = (list: EntriesView): number =>
  list.labels.length < 2 ? 0 : nameWidth(list) + cellsWidth(cellSizes(list).map(({ least }) => least));

/**
 * Divide the width of a table between the attributes.
 * @param list the list
 * @param width the width of the table
 * @returns the widths of those that have room; the first one always has
 */
function cellWidths(list: EntriesView, width: number): number[] {
  const sizes = cellSizes(list);
  if (sizes.length === 1) return sizes.map(({ full }) => Math.min(full, Math.floor(width * CELL_SHARE)));
  const room = width - nameWidth(list);
  const widths: number[] = [];
  let used = 0;
  for (const { least } of sizes) {
    if (widths.length > 0 && used + least + CELL_GAP > room) break;
    widths.push(least);
    used += least + CELL_GAP;
  }
  // What the names do not need goes to the longer texts.
  const longest = Math.max(longestName(list), widths.length < sizes.length ? NOTE_WIDTH : 0);
  let spare = Math.max(0, width - Math.min(longest, width / 2) - used);
  return widths.map((each, index) => {
    const more = Math.min(spare, (sizes[index] as CellSize).full - each);
    spare -= more;
    return Math.floor(each + more);
  });
}

/**
 * The width a table is drawn with. Without bars, which need the width, a value far from its name is hard to read.
 * @param list the list
 * @param width the width there is
 * @param widths the widths of its attributes
 * @returns the width for its names and attributes, no more than there is
 */
function drawnWidth(list: EntriesView, width: number, widths: readonly number[]): number {
  if (widths.length === 0 || barColumns(list).includes(true)) return width;
  const isCut = widths.length < list.labels.length;
  const names = Math.max(longestName(list), isCut ? NOTE_WIDTH : 0);
  return Math.min(width, Math.ceil(names + TABLE_AIR + cellsWidth(widths)));
}

/**
 * How many attributes of a table have no room. Tables only stand side by side when none is missing.
 * @param list the list
 * @param width the width of the card
 * @returns the number
 */
const missingCells = (list: EntriesView, width: number): number =>
  list.labels.length - cellWidths(list, width).length;

/**
 * The least width of a table, by which several of them stand side by side: short entries need little.
 * @param list the list
 * @returns the width
 */
function sideWidth(list: EntriesView): number {
  if (barColumns(list).includes(true)) return Math.max(ROW_MIN_WIDTH, tableWidth(list));
  const own = longestName(list) + cellsWidth(cellSizes(list).map(({ least }) => least));
  return Math.max(tableWidth(list), SIDE_MIN_WIDTH, Math.min(ROW_MIN_WIDTH, own));
}

/** How the entries of a list are drawn in a certain width. */
interface Grid {
  /** The least height of a row, the space between two and what stands above them. */
  readonly row: number;
  readonly gap: number;
  readonly head: number;
  /** How many entries can stand side by side. */
  readonly columns: number;
}

/**
 * The height of the box of an entry.
 * @param list the list
 * @param cells the attributes in it
 * @returns the height
 */
function boxHeight(list: EntriesView, cells: number): number {
  const bars = barColumns(list).slice(0, cells).filter(Boolean).length;
  return BOX_PAD_Y + BOX_NAME + cells * BOX_LINE + bars * BOX_BAR;
}

/**
 * How the entries of a list are drawn.
 * @param list the list
 * @param width the width for it
 * @param cells the attributes in a box
 * @returns the grid
 */
function gridOf(list: EntriesView, width: number, cells: number): Grid {
  const most = Math.max(1, list.rows.length);
  if (list.show === "tiles") {
    const least = cells > 1 ? BOX_WIDTH.more : BOX_WIDTH.one;
    const columns = Math.max(1, Math.min(most, columnsIn(width, least, TILE_GAP)));
    return { row: boxHeight(list, cells), gap: TILE_GAP, head: 0, columns };
  }
  const least = sideWidth(list);
  const columns = Math.max(1, Math.min(most, columnsIn(width, least, COLUMN_GAP)));
  // Attributes without a name need the line as well when it tells that some are missing.
  const isNamed = list.labels.some((label) => label !== "") || missingCells(list, width) > 0;
  return {
    row: barColumns(list).includes(true) ? ROW_BAR_HEIGHT : ROW_HEIGHT,
    gap: ROW_GAP,
    head: list.rows.length > 0 && isNamed ? TABLE_HEAD : 0,
    columns,
  };
}

/** A list with its place on the card. */
export interface ListBox {
  readonly field: number;
  readonly label: string;
  readonly list: EntriesView;
  readonly width: number;
}

/**
 * Place the entries of a list.
 * @param box the list
 * @param height the height for its name and its entries
 * @param stretched whether the rows get higher when there is room
 * @returns the section
 */
function placeEntries(box: ListBox, height: number, stretched: boolean): Section {
  const { field, label, list, width } = box;
  const room = height - (label === "" ? 0 : LINE_HEIGHT + BLOCK_GAP);
  // A box that is too high does without its last attributes.
  let cells = list.labels.length;
  if (list.show === "tiles") while (cells > 1 && boxHeight(list, cells) > room) cells -= 1;
  const grid = gridOf(list, width, cells);
  const { row, gap, head } = grid;
  const most = Math.max(1, Math.floor((room - head + gap) / (row + gap)));
  const columns = Math.min(grid.columns, Math.max(1, Math.ceil(list.rows.length / most)));
  const shown = Math.min(list.rows.length, most * columns);
  const perColumn = Math.max(1, Math.ceil(shown / columns));
  const share = (room - head + gap) / perColumn - gap;
  const rowHeight = stretched ? Math.floor(Math.min(row * ROW_STRETCH, Math.max(row, share))) : row;
  const side = (width + COLUMN_GAP) / columns - COLUMN_GAP;
  const widths = cellWidths(list, side);
  const drawn = drawnWidth(list, side, widths);
  const block = { field, columns, shown, height: head + perColumn * (rowHeight + gap) - gap };
  const entries: BlockPlan =
    list.show === "tiles"
      ? { type: "boxes", ...block, boxHeight: rowHeight, cells, cut: list.labels.length - cells }
      : {
          type: "table",
          ...block,
          perColumn,
          rowHeight,
          head: head > 0,
          widths,
          width: drawn,
          hasNote: drawn - cellsWidth(widths) >= NOTE_WIDTH,
          cut: list.labels.length - widths.length,
        };
  const heading: BlockPlan = { type: "heading", field, height: LINE_HEIGHT, more: list.total - shown };
  return section(label === "" ? [entries] : [heading, entries]);
}

/**
 * The section of a list with some of its entries.
 * @param box the list
 * @param fit how many entries it shows
 * @returns the section
 */
export function entriesSection(box: ListBox, fit: Fit): Section {
  const { label, list, width } = box;
  if (isChart(list)) return chartSection({ ...box, list }, fit);
  const { row, gap, head, columns } = gridOf(list, width, fit === "compact" ? 1 : list.labels.length);
  const rows = Math.ceil(
    Math.min(fit === "wanted" && columns > 1 ? ROWS_BESIDE : ROWS[fit], Math.max(1, list.rows.length)) /
      columns,
  );
  const name = label === "" ? 0 : LINE_HEIGHT + BLOCK_GAP;
  return placeEntries(box, name + head + rows * (row + gap) - gap, false);
}

/**
 * The lists of a card in a certain width.
 * @param card the card
 * @param width the width
 * @returns the lists by the index of their value
 */
export const listsOf = (card: CardView, width: number): ReadonlyMap<number, ListBox> =>
  new Map(
    card.fields.flatMap(({ entries: list, label }, field) =>
      list === null ? [] : [[field, { field, label, list, width }] as const],
    ),
  );

/**
 * The list a section shows.
 * @param part the section
 * @param lists the lists of the card
 * @returns the list, undefined for single values
 */
export function listIn(part: SectionPlan, lists: ReadonlyMap<number, ListBox>): ListBox | undefined {
  const block = part.blocks.at(-1);
  return block !== undefined && "shown" in block ? lists.get(block.field) : undefined;
}

/**
 * Whether the attributes of every list have room.
 * @param card the card
 * @param width the width
 * @returns true when no table has to leave one out
 */
export const hasRoomForCells = (card: CardView, width: number): boolean =>
  card.fields.every(({ entries }) => entries?.show !== "table" || tableWidth(entries) <= width);

/** The width a longer name keeps when the text gets larger although an attribute has no room. */
const KEPT_NAME_WIDTH = 110;

/**
 * Whether a larger text costs a card with tables nothing: all attributes have room, or as many as in the usual size.
 * @param card the card
 * @param width the width in the larger size
 * @param usual the width in the usual size
 * @returns true when no table loses an attribute or much of its names
 */
export const keepsCells = (card: CardView, width: number, usual: number): boolean =>
  card.fields.every(({ entries }) => {
    if (entries?.show !== "table" || tableWidth(entries) <= width) return true;
    const widths = cellWidths(entries, width);
    const names = width - cellsWidth(widths);
    return (
      widths.length === cellWidths(entries, usual).length &&
      names >= Math.min(KEPT_NAME_WIDTH, longestName(entries))
    );
  });

/**
 * Give the lists of a column the height that is left, in equal shares; what one does not need goes to the others.
 * @param sections the sections
 * @param lists the lists of the card
 * @param room the height of the column
 * @returns the sections with as many entries as there is room for
 */
export function growLists(
  sections: readonly Section[],
  lists: ReadonlyMap<number, ListBox>,
  room: number,
): readonly Section[] {
  const growing = sections
    .flatMap((each) => {
      const list = listIn(each, lists);
      // Columns grow like a graph (stretch in boardCard.ts).
      return list === undefined || isChart(list.list)
        ? []
        : [{ each, list, wish: entriesSection(list, "all").height - each.height }];
    })
    .toSorted((a, b) => a.wish - b.wish);
  // Rows are only made higher when no graph can use the height.
  const stretched = !sections.some(hasGrowing);
  let spare = Math.max(0, room - stackedSections(sections));
  const grown = new Map<Section, Section>();
  // First more entries for all of them, then higher rows: a short list must not take the room of a long one.
  for (const isHigher of stretched ? [false, true] : [false]) {
    growing.forEach(({ each, list, wish }, index) => {
      const { height } = grown.get(each) ?? each;
      const share = spare / (growing.length - index);
      const more = isHigher ? share : Math.min(share, Math.max(0, wish));
      const larger = placeEntries(list, height + more, isHigher);
      grown.set(each, larger);
      spare = Math.max(0, spare - (larger.height - height));
    });
  }
  return sections.map((each) => grown.get(each) ?? each);
}

/**
 * The entries without room.
 * @param columns the sections of the card
 * @param lists the lists of the card
 * @returns their number: of all lists, and of those without a name, where no heading tells it
 */
export function missingEntries(
  columns: readonly (readonly Section[])[],
  lists: ReadonlyMap<number, ListBox>,
): { readonly all: number; readonly untold: number } {
  const missing = columns.flat().flatMap((each) => {
    const box = listIn(each, lists);
    const block = each.blocks.at(-1);
    if (box === undefined || block === undefined || !("shown" in block)) return [];
    return [{ count: box.list.total - block.shown, isTold: box.label !== "" }];
  });
  return {
    all: sum(missing.map(({ count }) => count)),
    untold: sum(missing.map(({ count, isTold }) => (isTold ? 0 : count))),
  };
}
