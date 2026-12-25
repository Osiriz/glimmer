/**
 * Divides the display between the cards of the Custom API source and places their values. A pure function, so the page
 * that draws the cards and the form that says whether everything fits come to the same result. Without zod, because the
 * card page bundles this file.
 *
 * What is wanted: everything visible, as large as possible. So the largest text size is taken with which all cards fit
 * in one of the possible divisions into columns. When even the smallest does not hold them all, the last values of a
 * card are left out and counted, never cut.
 *
 * All sizes are layout pixels of the 3.5" display at text size 1; the page enlarges them by {@link BoardPlan.scale}.
 * The heights are those of card.css: change both (card/markup.test.ts compares them).
 */

import { displayScale } from "../../shared/display/displayScale";
import type { CardView, FieldView, ListView, ValuesView } from "./view";

/** A room in layout pixels. */
export interface Room {
  readonly width: number;
  readonly height: number;
}

/** A small box with a value; `span` is how many columns it covers. */
export interface TilePlan {
  readonly field: number;
  readonly span: number;
}

/**
 * A part of a card, over its whole width.
 * - `figure`: a large value with its name beside it, or below it when it has the card for itself
 * - `line`: a name and a value in one line
 * - `bar`, `plot`: the bar and the graph of the value above
 * - `prose`: a name and below it a longer text
 * - `tiles`: small boxes side by side
 * - `rows`: the entries of a list
 */
export type BlockPlan =
  | {
      readonly type: "figure";
      readonly field: number;
      readonly height: number;
      /** The font size. */
      readonly size: number;
      readonly alone: boolean;
    }
  | { readonly type: "line"; readonly field: number; readonly height: number }
  | { readonly type: "bar" | "plot"; readonly field: number; readonly height: number }
  | { readonly type: "prose"; readonly field: number; readonly height: number; readonly lines: number }
  | {
      readonly type: "tiles";
      readonly height: number;
      readonly columns: number;
      readonly tiles: readonly TilePlan[];
    }
  | {
      readonly type: "rows";
      readonly height: number;
      readonly columns: number;
      /** The rows of one column and the height of each. */
      readonly perColumn: number;
      readonly rowHeight: number;
      /** The entries that are shown. */
      readonly shown: number;
    };

/** A value with all that belongs to it; the parts stand closer together than the sections. */
export interface SectionPlan {
  readonly blocks: readonly BlockPlan[];
}

/** One card. */
export interface CardPlan {
  readonly column: number;
  readonly row: number;
  readonly rowSpan: number;
  /** The sections, in one column or in two side by side. */
  readonly columns: readonly (readonly SectionPlan[])[];
  /** The space between two sections. */
  readonly gap: number;
  /** Values or entries without room. */
  readonly hidden: number;
}

/** The whole page below the header. */
export interface BoardPlan {
  readonly scale: number;
  readonly columns: number;
  /** The heights of the rows of cards. */
  readonly rows: readonly number[];
  /** In the order of the cards. */
  readonly cards: readonly CardPlan[];
}

/** The text sizes, the largest first. */
const SCALES = [1.85, 1.65, 1.5, 1.35, 1.2, 1.1, 1] as const;
/** The space between two cards. */
export const CARD_GAP = 7;
/** What the padding and the border of a card take. */
const CARD_PAD_X = 26;
const CARD_PAD_Y = 20;
/** The highest a graph gets, as a share of the width of its card. */
const PLOT_MAX_SHARE = 2;
/** The least width inside a card. */
const CARD_MIN_WIDTH = 150;
/** From this width on the sections of a card stand in two columns, with this space between them. */
const TWO_COLUMNS_FROM = 460;
const COLUMN_GAP = 18;

const TITLE_HEIGHT = 18;
/** Between two sections (it grows up to the second one when there is room) and inside of one. */
const SECTION_GAP = 6;
const SECTION_GAP_MAX = 12;
const BLOCK_GAP = 3;

const FIGURE_HEIGHT = 30;
const FIGURE_SIZE = 26;
const FIGURE_SMALL_SIZE = 18;
/** A value that has a card for itself: from this height on, and its largest size. */
const ALONE_HEIGHT = 60;
const ALONE_MAX_SIZE = 110;
const LINE_HEIGHT = 18;
const BAR_HEIGHT = 9;
/** The least height of a graph, and the one it should have. */
const PLOT_HEIGHT = { wanted: 64, least: 40, compact: 28 } as const;
const PROSE_LABEL = 14;
const PROSE_LINE = 17;
const PROSE_MAX_LINES = 3;

const TILE_HEIGHT = 34;
const TILE_GAP = 6;
const TILE_MIN_WIDTH = 78;
const TILE_MAX_COLUMNS = 4;
/** How much higher a tile gets when there is room. */
const TILE_STRETCH = 14;

/** What the padding and the border of a tile take. */
const TILE_PAD_X = 14;

/** A row of a list, with and without a bar, and the space to the next one. */
const ROW_HEIGHT = 18;
const ROW_BAR_HEIGHT = 27;
const ROW_GAP = 4;
/** How much higher a row gets when there is room. */
const ROW_STRETCH = 1.4;
const ROW_MIN_WIDTH = 200;
const ROW_LEAST_WIDTH = 150;
/** The entries a list shows, by how large it is drawn. */
const ROWS = { wanted: 10, least: 2, compact: 1 } as const;

/** The width of a character at the sizes of card.css, on the safe side. */
const CHAR = { large: 15.4, medium: 11, label: 6.6, prose: 7.2, tile: 7.9, tileLabel: 7 } as const;

/** The divisions into columns by the number of cards; the first of three cards is as high as the other two. */
const COLUMNS = [[1], [1, 2], [1, 2, 3], [1, 2, 4]] as const;

/** How large a card is drawn: as it should be, with low graphs, or with the first value no larger than the others. */
type Fit = keyof typeof PLOT_HEIGHT;

/** A section that is being planned. */
interface Section {
  readonly blocks: BlockPlan[];
  readonly height: number;
  /** The values in it. */
  readonly fields: number;
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
/**
 * The height of things below each other.
 * @param heights their heights
 * @param gap the space between two of them
 * @returns the height of all
 */
const stacked = (heights: readonly number[], gap: number): number =>
  sum(heights) + gap * Math.max(0, heights.length - 1);

/**
 * A section of its blocks.
 * @param blocks the blocks
 * @param fields the values in it
 * @returns the section
 */
function section(blocks: BlockPlan[], fields = 1): Section {
  return {
    blocks,
    fields,
    height: stacked(
      blocks.map(({ height }) => height),
      BLOCK_GAP,
    ),
  };
}

/**
 * A longer text below its name.
 * @param field the index of the value
 * @param view the value
 * @param width the width of the card
 * @returns the section
 */
function proseSection(field: number, view: FieldView, width: number): Section {
  const lines = Math.min(
    PROSE_MAX_LINES,
    Math.max(1, Math.ceil((view.text.length * CHAR.prose) / (width * 0.92))),
  );
  const label = view.label === "" ? 0 : PROSE_LABEL;
  return section([{ type: "prose", field, lines, height: label + lines * PROSE_LINE }]);
}

/**
 * Whether the first value of a card stands beside its name in full size.
 * @param view the value
 * @param width the width of the card
 * @returns true when there is room for both
 */
function isRoomy(view: FieldView, width: number): boolean {
  const label = view.label === "" ? 0 : view.label.length * CHAR.label + 8;
  return view.text.length * CHAR.large + label <= width;
}

/**
 * A value with its bar or its graph.
 * @param field the index of the value
 * @param view the value
 * @param head how the value is written
 * @param fit how high the graph is
 * @returns the section
 */
function numberSection(field: number, view: FieldView, head: BlockPlan, fit: Fit): Section {
  return section([
    head,
    ...(view.fill === null ? [] : [{ type: "bar", field, height: BAR_HEIGHT } as const]),
    ...(view.graph === null ? [] : [{ type: "plot", field, height: PLOT_HEIGHT[fit] } as const]),
  ]);
}

/**
 * The first value of a card, large unless the card is compact.
 * @param view the value
 * @param width the width of the card
 * @param fit how large it is drawn
 * @returns the section
 */
function firstSection(view: FieldView, width: number, fit: Fit): Section {
  const large = isRoomy(
    { ...view, label: view.label.slice(0, Math.floor((width * 0.35) / CHAR.label)) },
    width,
  );
  if (view.prose && !large && view.text.length * CHAR.medium > width * 0.65)
    return proseSection(0, view, width);
  if (fit === "compact") return numberSection(0, view, { type: "line", field: 0, height: LINE_HEIGHT }, fit);
  return numberSection(
    0,
    view,
    {
      type: "figure",
      field: 0,
      height: FIGURE_HEIGHT,
      size: large ? FIGURE_SIZE : FIGURE_SMALL_SIZE,
      alone: false,
    },
    fit,
  );
}

/**
 * How many tiles stand side by side.
 * @param width the width of the card
 * @returns the number, at least one
 */
const tilesInRow = (width: number): number =>
  Math.max(1, Math.min(TILE_MAX_COLUMNS, Math.floor((width + TILE_GAP) / (TILE_MIN_WIDTH + TILE_GAP))));

/**
 * Whether a value becomes a tile.
 * @param view the value
 * @returns true without a graph and a bar
 */
const isSmall = (view: FieldView): boolean => view.graph === null && view.fill === null;

/**
 * Put small values side by side, as many rows as they need.
 * @param fields the values with their index
 * @param width the width of the card
 * @returns one section per row
 */
function tileSections(
  fields: readonly { readonly field: number; readonly view: FieldView }[],
  width: number,
): Section[] {
  const inRow = tilesInRow(width);
  // Two rows of two instead of three and a single one.
  const columns = fields.length === 4 && inRow === 3 ? 2 : Math.min(inRow, fields.length);
  const pitch = (width + TILE_GAP) / columns;
  const rows: { used: number; tiles: { field: number; span: number }[] }[] = [];
  for (const { field, view } of fields) {
    const dot = view.dot === null ? 0 : 14;
    const text =
      Math.max(view.text.length * CHAR.tile + dot, view.label.length * CHAR.tileLabel) + TILE_PAD_X;
    // The name may be cut, but only a little; the value decides how wide the tile is.
    const wanted = Math.max(
      view.text.length * CHAR.tile + dot + TILE_PAD_X,
      Math.min(text, TILE_MIN_WIDTH * 1.5),
    );
    const span = Math.min(columns, Math.max(1, Math.ceil((wanted + TILE_GAP) / pitch)));
    const row = rows.at(-1);
    if (row && row.used + span <= columns) {
      row.tiles.push({ field, span });
      row.used += span;
    } else rows.push({ used: span, tiles: [{ field, span }] });
  }
  return rows.map(({ used, tiles }) => {
    // The last tile takes what is left, so that a row has no hole.
    const filled = tiles.map((tile, index) =>
      index === tiles.length - 1 ? { ...tile, span: tile.span + columns - used } : tile,
    );
    return section([{ type: "tiles", height: TILE_HEIGHT, columns, tiles: filled }], tiles.length);
  });
}

/**
 * The sections of a card with single values: the first one large, then graphs, bars and longer texts, then the others
 * as tiles.
 * @param fields the values
 * @param width the width of the card
 * @param fit how high the graphs are
 * @returns the sections
 */
function valueSections(fields: readonly FieldView[], width: number, fit: Fit): Section[] {
  const sections: Section[] = [];
  const small: { field: number; view: FieldView }[] = [];
  fields.forEach((view, field) => {
    if (field === 0 && view.dot === null) sections.push(firstSection(view, width, fit));
    else if (view.graph !== null || view.fill !== null) {
      sections.push(numberSection(field, view, { type: "line", field, height: LINE_HEIGHT }, fit));
    } else if (view.prose && view.text.length * CHAR.tile + TILE_PAD_X > width) {
      sections.push(proseSection(field, view, width));
    } else small.push({ field, view });
  });
  return [...sections, ...tileSections(small, width)];
}

/**
 * Whether there is a graph in a section.
 * @param part the section
 * @returns true for a graph
 */
const hasPlot = (part: SectionPlan): boolean => part.blocks.some(({ type }) => type === "plot");

/**
 * The height of sections below each other.
 * @param sections the sections
 * @returns the height
 */
const stackedSections = (sections: readonly Section[]): number =>
  stacked(
    sections.map(({ height }) => height),
    SECTION_GAP,
  );

/** Where a card stands. */
type Place = Pick<CardPlan, "column" | "row" | "rowSpan">;

/** A card that is being placed. */
interface CardBox extends Place {
  readonly card: CardView;
  /** The width inside. */
  readonly width: number;
}

/**
 * Divide the sections of a wide card between two columns that are about equally high; a graph counts more than its least
 * height, because it takes what is left.
 * @param sections the sections, two or more
 * @returns the two columns
 */
function intoColumns(sections: readonly Section[]): readonly (readonly Section[])[] {
  const height = (part: readonly Section[]): number =>
    stacked(
      part.map((each) => each.height + (hasPlot(each) ? PLOT_HEIGHT.wanted : 0)),
      SECTION_GAP,
    );
  const cuts = sections
    .slice(1)
    .map((_section, index) => [sections.slice(0, index + 1), sections.slice(index + 1)] as const);
  const highest = cuts.map(([left, right]) => Math.max(height(left), height(right)));
  return cuts[highest.indexOf(Math.min(...highest))] as (typeof cuts)[number];
}

/**
 * The sections of a card in their columns; a wide card plans its values for half of its width.
 * @param card the card
 * @param width its width inside
 * @param fit how large it is drawn
 * @param count how many sections are kept
 * @returns the columns
 */
function sectionColumns(
  card: ValuesView,
  width: number,
  fit: Fit,
  count = Infinity,
): readonly (readonly Section[])[] {
  const half = (width - COLUMN_GAP) / 2;
  const wide = width >= TWO_COLUMNS_FROM ? valueSections(card.fields, half, fit).slice(0, count) : [];
  if (wide.length >= 2) return intoColumns(wide);
  return [valueSections(card.fields, width, fit).slice(0, count)];
}

/**
 * The height of the rows of a list.
 * @param list the list
 * @returns the height of one
 */
const rowHeightOf = (list: ListView): number => (list.bars ? ROW_BAR_HEIGHT : ROW_HEIGHT);

/**
 * The columns a list can have.
 * @param list the list
 * @param width the width of the card
 * @returns the most columns
 */
const listColumns = (list: ListView, width: number): number =>
  Math.max(1, Math.min(Math.floor((width + COLUMN_GAP) / (ROW_MIN_WIDTH + COLUMN_GAP)), list.rows.length));

/**
 * The height a list needs for some of its rows.
 * @param list the list
 * @param width the width of the card
 * @param count the rows
 * @returns the height
 */
function listHeight(list: ListView, width: number, count: number): number {
  const perColumn = Math.ceil(Math.min(count, Math.max(1, list.rows.length)) / listColumns(list, width));
  return perColumn * (rowHeightOf(list) + ROW_GAP) - ROW_GAP;
}

/**
 * The height a card needs, with its padding.
 * @param box the card
 * @param fit how large it is drawn
 * @param count how many sections are kept
 * @returns the height
 */
function cardHeight(box: CardBox, fit: Fit, count = Infinity): number {
  const { card, width } = box;
  const title = card.title === "" ? 0 : TITLE_HEIGHT + SECTION_GAP;
  const content =
    card.type === "list"
      ? listHeight(card, width, ROWS[fit])
      : Math.max(...sectionColumns(card, width, fit, count).map(stackedSections));
  return CARD_PAD_Y + title + content;
}

/**
 * How much higher a card should be: a list until all entries are shown, a graph until it has its usual height.
 * @param box the card
 * @param fit how large it is drawn
 * @returns the height beyond the one it needs
 */
function wishOf(box: CardBox, fit: Fit): number {
  const { card, width } = box;
  if (card.type === "values") return cardHeight(box, "wanted") - cardHeight(box, fit);
  return listHeight(card, width, Infinity) - listHeight(card, width, ROWS[fit]);
}

/**
 * How much height a card can use when every wish is fulfilled.
 * @param box the card
 * @returns any height for a graph, nothing for the others
 */
const plotWish = (box: CardBox): number =>
  box.card.type === "values" && box.card.fields.some(({ graph }) => graph !== null) ? Infinity : 0;

/** What is in a card of a certain size. */
type CardContent = Pick<CardPlan, "columns" | "gap" | "hidden">;

/**
 * Place the entries of a list.
 * @param list the list
 * @param width the width of the card
 * @param height the height for the rows, without a title
 * @returns the content of the card
 */
function placeList(list: ListView, width: number, height: number): CardContent {
  const least = rowHeightOf(list);
  const title = list.title === "" ? 0 : TITLE_HEIGHT + SECTION_GAP;
  const most = Math.max(1, Math.floor((height - title + ROW_GAP) / (least + ROW_GAP)));
  const columns = Math.min(listColumns(list, width), Math.max(1, Math.ceil(list.rows.length / most)));
  const shown = Math.min(list.rows.length, most * columns);
  const hidden = list.total - shown;
  // The number of the missing ones stands in the line of the title.
  if (hidden > 0 && list.title === "") return placeList({ ...list, title: " " }, width, height);
  const perColumn = Math.max(1, Math.ceil(shown / columns));
  const room = (height - title + ROW_GAP) / perColumn - ROW_GAP;
  const rowHeight = Math.floor(Math.min(least * ROW_STRETCH, Math.max(least, room)));
  const block: BlockPlan = {
    type: "rows",
    columns,
    perColumn,
    rowHeight,
    shown,
    height: perColumn * (rowHeight + ROW_GAP) - ROW_GAP,
  };
  return { columns: [[{ blocks: [block] }]], gap: SECTION_GAP, hidden };
}

/**
 * Give a column the height that is left: to its graphs, otherwise a little to its tiles.
 * @param sections the sections
 * @param width the width of the card
 * @param room the height of the column
 * @returns the sections with their final heights
 */
function stretch(sections: readonly Section[], width: number, room: number): Section[] {
  const type = sections.some(hasPlot) ? "plot" : "tiles";
  const blocks = sections.flatMap((each) => each.blocks).filter((block) => block.type === type);
  if (blocks.length === 0) return [...sections];
  const spare = Math.max(0, room - stackedSections(sections));
  const share = Math.floor(spare / blocks.length);
  const more = Math.min(share, type === "plot" ? Math.floor(width * PLOT_MAX_SHARE) : TILE_STRETCH);
  return sections.map((each) =>
    section(
      each.blocks.map((block) => (block.type === type ? { ...block, height: block.height + more } : block)),
      each.fields,
    ),
  );
}

/**
 * Place the values of a card with as many sections as there is room for.
 * @param card the card
 * @param width its width inside
 * @param height its height inside
 * @param fit how large it is drawn
 * @returns the content
 */
function placeValues(card: ValuesView, width: number, height: number, fit: Fit): CardContent {
  for (let count = sectionColumns(card, width, fit).flat().length; ; count -= 1) {
    const columns = sectionColumns(card, width, fit, count);
    const hidden = card.fields.length - sum(columns.flat().map((each) => each.fields));
    const room = height - (card.title === "" && hidden === 0 ? 0 : TITLE_HEIGHT + SECTION_GAP);
    // The first value always stays: a card without any says nothing.
    if (count > 1 && columns.some((sections) => stackedSections(sections) > room)) continue;
    const stretched = columns.map((sections) => stretch(sections, width, room));
    const gaps = stretched
      .filter((sections) => sections.length > 1)
      .map((sections) => SECTION_GAP + (room - stackedSections(sections)) / (sections.length - 1));
    const gap = Math.floor(Math.min(SECTION_GAP_MAX, ...gaps));
    return { columns: stretched, gap: Math.max(SECTION_GAP, gap), hidden };
  }
}

/**
 * The only value of a card, as large as the card allows.
 * @param view the value
 * @param width the width of the card
 * @param room the height for it
 * @returns the content of the card
 */
function placeAlone(view: FieldView, width: number, room: number): CardContent {
  const label = view.label === "" ? 0 : PROSE_LABEL + BLOCK_GAP;
  // A percent sign and an M are much wider than a digit; that adds up at this size.
  const characters = [...view.text].reduce((total, each) => total + (/[%MW@]/.test(each) ? 1.7 : 1), 0);
  const widest = (width / (characters * CHAR.large)) * FIGURE_SIZE;
  const size = Math.floor(Math.min(ALONE_MAX_SIZE, widest, (room - label) * 0.7));
  const block: BlockPlan = { type: "figure", field: 0, height: room, size, alone: true };
  return { columns: [[{ blocks: [block] }]], gap: SECTION_GAP, hidden: 0 };
}

/**
 * Place the content of a card.
 * @param box the card
 * @param height its height inside
 * @returns the content; the last values are left out when there is no room for them even with a small first one
 */
function placeCard(box: CardBox, height: number): CardContent {
  const { card, width } = box;
  if (card.type === "list") return placeList(card, width, height);
  const [only, second] = card.fields;
  const room = height - (card.title === "" ? 0 : TITLE_HEIGHT + SECTION_GAP);
  if (only && !second && only.dot === null && !only.prose && isSmall(only) && room >= ALONE_HEIGHT) {
    return placeAlone(only, width, room);
  }
  const usual = placeValues(card, width, height, "least");
  const fits = height + CARD_PAD_Y >= cardHeight(box, "least", 1);
  if (usual.hidden === 0 && fits) return usual;
  const compact = placeValues(card, width, height, "compact");
  return compact.hidden < usual.hidden || !fits ? compact : usual;
}

/**
 * Where a card stands: down the first column, then the next one. Of three cards in two columns the first is as high
 * as the other two together.
 * @param index the card
 * @param count the number of cards
 * @param columns the number of columns
 * @returns the place
 */
function placeOf(index: number, count: number, columns: number): Place {
  if (count === 3 && columns === 2) {
    return index === 0 ? { column: 0, row: 0, rowSpan: 2 } : { column: 1, row: index - 1, rowSpan: 1 };
  }
  const rows = count / columns;
  return { column: Math.floor(index / rows), row: index % rows, rowSpan: 1 };
}

/** A division of the display that is being tried. */
interface Attempt {
  readonly columns: number;
  readonly boxes: readonly CardBox[];
  readonly fit: Fit;
  /** The height each row of cards needs. */
  readonly needs: readonly number[];
}

/** How much a larger text may narrow a card: three tiles stay in a row, or only two. */
type Width = "roomy" | "narrow" | "any";
/** On a high display with little to show, larger texts are worth more than three tiles in a row: below this share. */
const LITTLE_SHARE = 0.5;

/**
 * Whether a card is wide enough for a larger text: the first value beside its whole name, some tiles in a row, a list
 * with room for its names.
 * @param box the card
 * @param demand how much room it should have
 * @returns true when nothing is squeezed
 */
function isWideEnough(box: CardBox, demand: Width): boolean {
  const { card, width } = box;
  if (demand === "any") return true;
  if (card.type === "list") return width >= (demand === "roomy" ? ROW_MIN_WIDTH : ROW_LEAST_WIDTH);
  const [first] = card.fields;
  if (first && first.dot === null && !first.prose && !isRoomy(first, width)) return false;
  const tiles = card.fields.filter((view, index) => view.dot !== null || (index > 0 && isSmall(view))).length;
  return tilesInRow(width) >= Math.min(demand === "roomy" ? 3 : 2, tiles);
}

/**
 * The cards that stand in one row only.
 * @param boxes all cards
 * @param row the row
 * @returns the cards in it
 */
const boxesOfRow = (boxes: readonly CardBox[], row: number): CardBox[] =>
  boxes.filter((box) => box.row === row && box.rowSpan === 1);

/**
 * Try a number of columns.
 * @param cards the cards
 * @param room the room, at the text size that is tried
 * @param columns the number of columns
 * @param fit how large the cards are drawn
 * @param demand how wide the cards have to be
 * @returns the division, null when the columns are too narrow
 */
function attempt(
  cards: readonly CardView[],
  room: Room,
  columns: number,
  fit: Fit,
  demand: Width,
): Attempt | null {
  const width = (room.width + CARD_GAP) / columns - CARD_GAP - CARD_PAD_X;
  if (width < CARD_MIN_WIDTH && columns > 1) return null;
  const boxes = cards.map((card, index) => ({ card, width, ...placeOf(index, cards.length, columns) }));
  if (!boxes.every((box) => isWideEnough(box, demand))) return null;
  const needs = Array.from(
    { length: Math.max(0, ...boxes.map(({ row, rowSpan }) => row + rowSpan)) },
    (_value, row) => Math.max(0, ...boxesOfRow(boxes, row).map((box) => cardHeight(box, fit))),
  );
  // Last, when the rows it covers are known.
  for (const box of boxes.filter(({ rowSpan }) => rowSpan > 1)) {
    const missing = cardHeight(box, fit) - stacked(needs, CARD_GAP);
    if (missing > 0) needs.forEach((need, row) => (needs[row] = need + missing / box.rowSpan));
  }
  return { columns, boxes, fit, needs };
}

/**
 * The rows that still wish for height.
 * @param open what each row wishes for
 * @returns their indexes
 */
const openRows = (open: readonly number[]): number[] => open.flatMap((left, row) => (left > 0 ? [row] : []));

/** A division with which everything fits. */
interface Fitting {
  readonly tried: Attempt;
  readonly scale: number;
  /** The share of the height the cards need. */
  readonly share: number;
}

/**
 * Give the rows of cards the height that is left: first to those that can use it, then to all.
 * @param tried the division
 * @param height the height of the room
 * @returns the heights of the rows; less than they need when there is no room
 */
function rowHeights(tried: Attempt, height: number): number[] {
  const { needs, boxes, fit } = tried;
  let spare = height - stacked(needs, CARD_GAP);
  if (spare < 0) {
    // Every card gets the room for its first value, and the rest by what each is missing.
    const base = needs.map((need, row) =>
      Math.min(
        need,
        Math.max(...boxes.filter((box) => box.row === row).map((box) => cardHeight(box, "compact", 1))),
      ),
    );
    const rest = Math.max(0, height - stacked(base, CARD_GAP));
    const missing = sum(needs) - sum(base);
    // Nothing is missing when the first values alone are too much already.
    const share = missing === 0 ? 0 : rest / missing;
    return base.map((each, row) => Math.floor(each + share * ((needs[row] as number) - each)));
  }
  const heights = [...needs];
  for (const wish of [(box: CardBox) => wishOf(box, fit), plotWish]) {
    const open = needs.map((_need, row) => Math.max(0, ...boxesOfRow(boxes, row).map((box) => wish(box))));
    // Equal shares; what one row does not need goes to the others.
    for (let rows = openRows(open); rows.length > 0 && spare >= 1; rows = openRows(open)) {
      const step = Math.min(spare / rows.length, ...rows.map((row) => open[row] as number));
      for (const row of rows) {
        heights[row] = (heights[row] as number) + step;
        open[row] = (open[row] as number) - step;
        spare -= step;
      }
    }
  }
  return heights.map((each) => Math.floor(each + spare / heights.length));
}

/** From this ratio on the cards rather stand side by side. */
const LANDSCAPE_RATIO = 1.25;

/**
 * The room for the cards on a display: what the header, the gap below it and the padding of card.css leave.
 * @param width the width of the display in pixels
 * @param height the height of the display in pixels
 * @returns the room, and whether cards rather stand side by side
 */
export function boardOf(width: number, height: number): { readonly room: Room; readonly landscape: boolean } {
  const { zoom, extraHeight } = displayScale(width, height);
  // --pad-extra: each of the five paddings and gaps above and below takes its share of a higher page.
  const extra = Math.min(extraHeight, 80) * 0.04;
  return {
    room: { width: width / zoom - 24, height: height / zoom - 64 - 5 * extra },
    landscape: width >= height * LANDSCAPE_RATIO,
  };
}

/**
 * Divide the page below the header.
 * @param cards the cards
 * @param room the room
 * @param landscape whether cards rather stand side by side
 * @returns the plan
 */
export function planBoard(cards: readonly CardView[], room: Room, landscape: boolean): BoardPlan {
  const options: readonly number[] = COLUMNS[Math.min(cards.length, COLUMNS.length) - 1] ?? [1];
  const order = landscape ? options.toReversed() : options;
  const at = (scale: number): Room => ({ width: room.width / scale, height: room.height / scale });
  const finish = (tried: Attempt, scale: number): BoardPlan => {
    const rows = rowHeights(tried, at(scale).height);
    const plans = tried.boxes.map((box) => {
      const { column, row, rowSpan } = box;
      const own = stacked(rows.slice(row, row + rowSpan), CARD_GAP);
      return { column, row, rowSpan, ...placeCard(box, own - CARD_PAD_Y) };
    });
    return { scale, columns: tried.columns, rows, cards: plans };
  };
  /**
   * The division with the largest text with which everything fits.
   * @param scales the text sizes, the largest first
   * @param fit how large the cards are drawn
   * @param demand how wide the cards have to be at a size above 1
   * @returns the division, its text size and the share of the height it needs; null when nothing fits
   */
  const largest = (scales: readonly number[], fit: Fit, demand: Width): Fitting | null => {
    for (const scale of scales) {
      const { height } = at(scale);
      for (const columns of order) {
        const tried = attempt(cards, at(scale), columns, fit, scale > 1 ? demand : "any");
        const need = tried === null ? Infinity : stacked(tried.needs, CARD_GAP);
        if (tried !== null && need <= height) return { tried, scale, share: need / height };
      }
    }
    return null;
  };
  let found = largest(SCALES, "wanted", "roomy");
  if (found !== null && found.share < LITTLE_SHARE) found = largest(SCALES, "wanted", "narrow");
  found ??= largest([1], "least", "any") ?? largest([1], "compact", "any");
  if (found !== null) return finish(found.tried, found.scale);

  // Not everything fits: the division that leaves out the least, as long as its cards have room at all.
  const plans = order
    .map((columns) => attempt(cards, room, columns, "least", "any"))
    .filter((tried) => tried !== null)
    .map((tried) => finish(tried, 1));
  const usable = plans.filter(({ rows }) => stacked(rows, CARD_GAP) <= room.height);
  const best = usable.length > 0 ? usable : plans;
  const hidden = best.map((plan) => sum(plan.cards.map((card) => card.hidden)));
  return best[hidden.indexOf(Math.min(...hidden))] as BoardPlan;
}
