/**
 * Places the values and lists of one card of the Custom API source: in sections, in one or two columns, as large as the
 * room allows. How the page is divided between the cards is in board.ts. Without zod, because the card page bundles
 * this file.
 *
 * All sizes are layout pixels of the 3.5" display at text size 1. The heights are those of card.css: change both
 * (card/markup.test.ts compares them).
 */

import { PLACEHOLDER } from "../../sourcekit/format";
import { entriesSection, growLists, hasRoomForCells, listIn, listsOf, missingEntries } from "./boardLists";
import type { ListBox } from "./boardLists";
import { isChart } from "./boardChart";
import {
  BLOCK_GAP,
  CHAR,
  COLUMN_GAP,
  columnsIn,
  GROWN_HEIGHT,
  hasGrowing,
  isGrowing,
  LINE_HEIGHT,
  section,
  SECTION_GAP,
  stacked,
  stackedSections,
  sum,
  TILE_GAP,
  VISUALS,
} from "./boardPlan";
import type { BlockPlan, Fit, Section, SectionPlan } from "./boardPlan";
import type { CardView, FieldView } from "./view";

/** One card. */
export interface CardPlan {
  readonly column: number;
  readonly row: number;
  readonly rowSpan: number;
  readonly columnSpan: number;
  /** The sections, in one column or in two side by side. */
  readonly columns: readonly (readonly SectionPlan[])[];
  /** The space between two sections. */
  readonly gap: number;
  /** Values and entries without room. */
  readonly hidden: number;
  /** Those of them that are told beside the title: the entries of a list with a name are told there. */
  readonly more: number;
  /** The values and lists without any room. */
  readonly dropped: number;
}

/** What the padding and the border of a card take from its height. */
export const CARD_PAD_Y = 20;

/** How much higher a graph gets at most, as a share of the width of its card. */
const GROWTH_MAX_SHARE = 2;

/** From this width on the sections of a card stand in two columns, with this space between them. */
const TWO_COLUMNS_FROM = 460;
const TITLE_HEIGHT = 18;
/** What the title of a card takes from its sections. */
const TITLE_LINE = TITLE_HEIGHT + SECTION_GAP;
const SECTION_GAP_MAX = 14;
const FIGURE_HEIGHT = 30;
const FIGURE_SIZE = 26;
const FIGURE_SMALL_SIZE = 18;
/** The space between a first value and its name beside it. */
const FIGURE_LABEL_GAP = 8;

/** A value that has a card for itself: from this height on, and its largest size. */
const ALONE_HEIGHT = 60;
const ALONE_MAX_SIZE = 110;
/** The size of its text as a share of the height. */
const ALONE_SHARE = 0.7;
const PROSE_LABEL = 14;
const PROSE_LINE = 17;
const PROSE_MAX_LINES = 3;
const TILE_HEIGHT = 34;
const TILE_MIN_WIDTH = 78;
const TILE_MAX_COLUMNS = 4;

/** How much higher a tile gets when there is room. */
const TILE_STRETCH = 18;

/** A row of tiles with nothing but dots, which stand beside their names. */
const DOTS_HEIGHT = 26;

/** The least width of a ring and the largest one, and the line with its name. */
const RING_MIN_WIDTH = 60;
const RING_MAX_WIDTH = 180;
const RING_LABEL = 18;

/** The largest size of a first value that takes the height that is left. */
const FIGURE_MAX_SIZE = 44;

/** What the padding and the border of a tile take. */
const TILE_PAD_X = 14;

/** What the dot of a state takes beside its text in a tile. */
const DOT_WIDTH = 14;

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
 * The width of the name beside a first value.
 * @param view the value
 * @returns the width with the space to the value, 0 without a name
 */
const labelWidth = (view: FieldView): number =>
  view.label === "" ? 0 : view.label.length * CHAR.label + FIGURE_LABEL_GAP;

/**
 * The width of a value in full size.
 * @param view the value
 * @returns the width with its dot
 */
const largeWidth = (view: FieldView): number =>
  view.text.length * CHAR.large + (view.dot === null ? 0 : CHAR.large);

/**
 * Whether a value stands beside its name in full size.
 * @param view the value
 * @param width the width of the card
 * @returns true when there is room for both
 */
export function isRoomy(view: FieldView, width: number): boolean {
  return largeWidth(view) + labelWidth(view) <= width;
}

/**
 * A value with what is drawn below it.
 * @param field the index of the value
 * @param view the value
 * @param head how the value is written
 * @param fit how high the graph is
 * @returns the section
 */
function numberSection(field: number, view: FieldView, head: BlockPlan, fit: Fit): Section {
  if (view.visual === null || view.visual.form === "ring") return section([head]);
  const { form } = view.visual;
  return section([head, { type: form, field, height: VISUALS[form].height[fit] }]);
}

/**
 * Whether a value is a ring, which holds its number and stands beside other rings.
 * @param view the value
 * @returns true for a ring
 */
export const isRing = (view: FieldView): boolean => view.visual?.form === "ring";

/**
 * Put rings side by side, in as few rows as they need, each with about the same number.
 * @param fields the values
 * @param width the width of the card
 * @param fit how large they are
 * @returns one section per row
 */
function ringSections(fields: readonly FieldView[], width: number, fit: Fit): Section[] {
  const rings = fields.flatMap((view, field) => (isRing(view) ? [field] : []));
  const rows = Math.ceil(rings.length / Math.max(1, columnsIn(width, RING_MIN_WIDTH, TILE_GAP)));
  const inRow = Math.ceil(rings.length / rows);
  const widest = Math.min(RING_MAX_WIDTH, (width + TILE_GAP) / inRow - TILE_GAP);
  const height = VISUALS.ring.height[fit];
  const most = Math.max(height, Math.floor(widest) + RING_LABEL);
  return Array.from({ length: rows }, (_row, row) => {
    const own = rings.slice(row * inRow, (row + 1) * inRow);
    return section([{ type: "rings", fields: own, height, most }], own.length);
  });
}

/**
 * Whether a value can be written large at all.
 * @param view the value
 * @returns false for a list, for a ring, which holds its number, and for a dot without a text
 */
export const canBeLarge = (view: FieldView): boolean =>
  view.entries === null && !isRing(view) && view.text !== "";

/**
 * Whether a value is to be written large: as the user wishes, otherwise the first one unless it is a state.
 * @param view the value
 * @param field its index
 * @returns true when it is
 */
export function isLarge(view: FieldView, field: number): boolean {
  if (!canBeLarge(view) || view.size === "small") return false;
  return view.size === "large" || (field === 0 && view.dot === null);
}

/**
 * Whether a value got the full size.
 * @param content its card as it was placed
 * @param field the index of the value
 * @returns true when it is written large
 */
export const isShownLarge = (content: Pick<CardPlan, "columns">, field: number): boolean =>
  content.columns
    .flat()
    .some(({ blocks }) =>
      blocks.some((block) => block.type === "figure" && block.field === field && block.size >= FIGURE_SIZE),
    );

/**
 * Whether the size of a value is a wish that makes a difference.
 * @param view the value
 * @param field its index
 * @returns false without a wish, for what has no size, and for a small value that is not large anyway
 */
export function wishesSize(view: FieldView, field: number): boolean {
  if (view.size === "large") return canBeLarge(view);
  return view.size === "small" && isLarge({ ...view, size: undefined }, field);
}

/**
 * Whether the wish for the size of a value was granted.
 * @param view the value
 * @param field its index
 * @param content its card as it was placed
 * @returns false when it should be large and is not, or small and has the place of a first value or none; true without
 *   a wish
 */
export function hasWantedSize(view: FieldView, field: number, content: Pick<CardPlan, "columns">): boolean {
  if (!wishesSize(view, field)) return true;
  if (view.size === "large") return isShownLarge(content, field);
  const blocks = content.columns.flat().flatMap((each) => each.blocks);
  return blocks.some((block) =>
    block.type === "tiles"
      ? block.tiles.some((tile) => tile.field === field)
      : block.type !== "figure" && "field" in block && block.field === field,
  );
}

/**
 * A large value, no larger than the others when the card is compact and nobody asked for it.
 * @param field the index of the value
 * @param view the value
 * @param width the width of the card
 * @param fit how large it is drawn
 * @returns the section
 */
function largeSection(field: number, view: FieldView, width: number, fit: Fit): Section {
  const large = isRoomy(
    { ...view, label: view.label.slice(0, Math.floor((width * 0.35) / CHAR.label)) },
    width,
  );
  if (view.prose && !large && view.text.length * CHAR.medium > width * 0.65)
    return proseSection(field, view, width);
  if (fit === "compact" && view.size !== "large")
    return numberSection(field, view, { type: "line", field, height: LINE_HEIGHT }, fit);
  return numberSection(
    field,
    view,
    {
      type: "figure",
      field,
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
export const tilesInRow = (width: number): number =>
  Math.max(1, Math.min(TILE_MAX_COLUMNS, columnsIn(width, TILE_MIN_WIDTH, TILE_GAP)));

/**
 * Whether a value becomes a tile.
 * @param view the value
 * @returns true without a graph and a bar
 */
export const isSmall = (view: FieldView): boolean => view.visual === null && view.entries === null;

/**
 * Whether a value is nothing but a dot, which stands beside its name.
 * @param view the value
 * @returns true for a yes or no
 */
const isDot = (view: FieldView): boolean => view.dot !== null && view.text === "";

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
    const dot = view.dot === null ? 0 : DOT_WIDTH;
    const value = view.text.length * CHAR.tile + dot + TILE_PAD_X;
    const name = view.label.length * CHAR.tileLabel + (isDot(view) ? dot : 0) + TILE_PAD_X;
    // The name may be cut, but only a little; the value decides how wide the tile is.
    const wanted = Math.max(value, Math.min(name, TILE_MIN_WIDTH * 1.5));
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
    const isDots = tiles.every(({ field }) =>
      fields.some((each) => each.field === field && isDot(each.view)),
    );
    const height = isDots ? DOTS_HEIGHT : TILE_HEIGHT;
    return section([{ type: "tiles", height, columns, tiles: filled }], tiles.length);
  });
}

/**
 * The sections of a card: large values, graphs, bars, longer texts and lists in their order, then the others as tiles.
 * All rings stand where the first one is.
 * @param fields the values
 * @param width the width of the card
 * @param fit how high the graphs are
 * @returns the sections
 */
function valueSections(fields: readonly FieldView[], width: number, fit: Fit): Section[] {
  const sections: Section[] = [];
  const small: { field: number; view: FieldView }[] = [];
  fields.forEach((view, field) => {
    if (isRing(view)) {
      if (fields.findIndex(isRing) === field) sections.push(...ringSections(fields, width, fit));
    } else if (view.entries !== null) {
      sections.push(entriesSection({ field, label: view.label, list: view.entries, width }, fit));
    } else if (isLarge(view, field)) sections.push(largeSection(field, view, width, fit));
    else if (view.visual !== null) {
      sections.push(numberSection(field, view, { type: "line", field, height: LINE_HEIGHT }, fit));
    } else if (view.prose && view.text.length * CHAR.tile + TILE_PAD_X > width) {
      sections.push(proseSection(field, view, width));
    } else small.push({ field, view });
  });
  return [...sections, ...tileSections(small, width)];
}

/** Where a card stands. */
export type Place = Pick<CardPlan, "column" | "row" | "rowSpan" | "columnSpan">;

/** A card that is being placed. */
export interface CardBox extends Place {
  readonly card: CardView;
  /** The width inside. */
  readonly width: number;
}

/**
 * Divide the sections of a wide card between two columns that are about equally high; a graph counts more than its least
 * height, because it takes what is left, and a list with as many entries as it should show.
 * @param sections the sections, two or more
 * @param lists the lists of the card
 * @returns the two columns
 */
function intoColumns(
  sections: readonly Section[],
  lists: ReadonlyMap<number, ListBox>,
): readonly (readonly Section[])[] {
  const height = (part: readonly Section[]): number =>
    stacked(
      part.map((each) => {
        const list = listIn(each, lists);
        if (list !== undefined) return entriesSection(list, "wanted").height;
        return each.height + (hasGrowing(each) ? GROWN_HEIGHT : 0);
      }),
      SECTION_GAP,
    );
  const cuts = sections
    .slice(1)
    .map((_section, index) => [sections.slice(0, index + 1), sections.slice(index + 1)] as const);
  const highest = cuts.map(([left, right]) => Math.max(height(left), height(right)));
  return cuts[highest.indexOf(Math.min(...highest))] as (typeof cuts)[number];
}

/**
 * The width of a column when the sections of a card stand in two of them.
 * @param width the width inside the card
 * @returns the width of one
 */
const halfOf = (width: number): number => (width - COLUMN_GAP) / 2;

/**
 * The sections of a card in their columns; a wide card plans its values for half of its width.
 * @param card the card
 * @param width its width inside
 * @param fit how large it is drawn
 * @param count how many sections are kept
 * @returns the columns
 */
function sectionColumns(
  card: CardView,
  width: number,
  fit: Fit,
  count = Infinity,
): readonly (readonly Section[])[] {
  const half = halfOf(width);
  const isWide = width >= TWO_COLUMNS_FROM && hasRoomForCells(card, half);
  const wide = isWide ? valueSections(card.fields, half, fit).slice(0, count) : [];
  if (wide.length >= 2) return intoColumns(wide, listsOf(card, half));
  return [valueSections(card.fields, width, fit).slice(0, count)];
}

/**
 * How many columns the lists of a card show that are drawn as columns.
 * @param card the card
 * @param width its width inside
 * @returns their number, 0 without such a list
 */
function chartColumns(card: CardView, width: number): number {
  if (!card.fields.some(({ entries }) => entries !== null && isChart(entries))) return 0;
  const blocks = sectionColumns(card, width, "wanted")
    .flat()
    .flatMap((each) => each.blocks);
  return sum(blocks.map((block) => (block.type === "chart" ? block.shown : 0)));
}

/**
 * Whether a larger text costs a card none of the columns its lists are drawn as.
 * @param card the card
 * @param width its width inside in the larger size
 * @param usual its width inside in the usual size
 * @returns true when as many are shown
 */
export const keepsColumns = (card: CardView, width: number, usual: number): boolean =>
  width === usual || chartColumns(card, width) >= chartColumns(card, usual);

/**
 * The height a card needs, with its padding.
 * @param box the card
 * @param fit how large it is drawn
 * @param count how many sections are kept
 * @returns the height
 */
export function cardHeight(box: CardBox, fit: Fit, count = Infinity): number {
  const { card, width } = box;
  const columns = sectionColumns(card, width, fit, count);
  const title = hasTitleLine(card, columns, width) ? TITLE_LINE : 0;
  return CARD_PAD_Y + title + Math.max(...columns.map(stackedSections));
}

/**
 * Whether a card has the line of its title: with a title, and to tell how many entries of a list without a name are
 * missing.
 * @param card the card
 * @param columns its sections
 * @param width its width inside
 * @returns true when the line is there
 */
function hasTitleLine(card: CardView, columns: readonly (readonly Section[])[], width: number): boolean {
  return card.title !== "" || missingEntries(columns, listsOf(card, width)).untold > 0;
}

/**
 * How much higher a card should be: a list until all entries are shown, a graph until it has its usual height.
 * @param box the card
 * @param fit how large it is drawn
 * @returns the height beyond the one it needs
 */
export const wishOf = (box: CardBox, fit: Fit): number =>
  Math.max(0, cardHeight(box, "all") - cardHeight(box, fit));

/**
 * How much height a card can use when every wish is fulfilled.
 * @param box the card
 * @returns any height for a graph, nothing for the others; a ring ends at the width of the card (stretchWish)
 */
export const growthWish = (box: CardBox): number =>
  box.card.fields.some(
    (view) =>
      (view.visual !== null && !isRing(view) && VISUALS[view.visual.form].grows) ||
      (view.entries !== null && isChart(view.entries)),
  )
    ? Infinity
    : 0;

/**
 * How much higher a card has to be for a large first value, which comes before more entries of a list.
 * @param fit how large it is drawn
 * @returns the height beyond the one it needs, by card
 */
export const figureWish =
  (fit: Fit) =>
  (box: CardBox): number =>
    fit === "compact" ? Math.max(0, cardHeight(box, "least") - cardHeight(box, fit)) : 0;

/** More height than any card can use. */
const ENDLESS = 4000;

/**
 * How much height a card without a graph can fill with larger values, rows and tiles.
 * @param box the card
 * @param fit how large it is drawn
 * @returns the height beyond the one it needs
 */
export function stretchWish(box: CardBox, fit: Fit): number {
  const content = placeCard(box, ENDLESS);
  const isTitled = box.card.title !== "";
  const first = content.columns[0]?.[0]?.blocks[0];
  const most =
    first?.type === "figure" && first.alone
      ? contentHeight({ columns: [], gap: 0 }, isTitled) + first.size / ALONE_SHARE + PROSE_LABEL
      : contentHeight(content, isTitled);
  return Math.max(0, CARD_PAD_Y + most - Math.max(cardHeight(box, "all"), cardHeight(box, fit)));
}

/** What is in a card of a certain size. */
type CardContent = Pick<CardPlan, "columns" | "gap" | "hidden" | "more" | "dropped">;

/**
 * Write the large values of a card larger when there is height left, each with an equal share of it.
 * @param sections the sections of a column
 * @param card the card
 * @param width the width of the column
 * @param room the height of the column
 * @returns the sections
 */
function enlarge(sections: readonly Section[], card: CardView, width: number, room: number): Section[] {
  const viewOf = (block: BlockPlan | undefined): FieldView | null => {
    if (block?.type !== "figure" || block.size < FIGURE_SIZE) return null;
    const view = card.fields[block.field] as FieldView;
    // A large dash says no more than a small one.
    return view.text === PLACEHOLDER ? null : view;
  };
  const count = sections.filter(({ blocks }) => viewOf(blocks[0]) !== null).length;
  const spare = (room - stackedSections(sections)) / Math.max(1, count);
  return sections.map((each) => {
    const [head, ...others] = each.blocks;
    const view = viewOf(head);
    if (head?.type !== "figure" || view === null) return each;
    const widest = ((width - labelWidth(view)) / largeWidth(view)) * FIGURE_SIZE;
    const highest = ((FIGURE_HEIGHT + spare) / FIGURE_HEIGHT) * FIGURE_SIZE;
    const size = Math.floor(Math.max(FIGURE_SIZE, Math.min(FIGURE_MAX_SIZE, widest, highest)));
    const height = Math.floor((size * FIGURE_HEIGHT) / FIGURE_SIZE);
    return section([{ ...head, size, height }, ...others], each.fields);
  });
}

/**
 * Give a column the height that is left: to its rings as far as they can use it and to its graphs, otherwise a little to
 * its tiles.
 * @param sections the sections
 * @param width the width of the card
 * @param room the height of the column
 * @returns the sections with their final heights
 */
function stretch(sections: readonly Section[], width: number, room: number): Section[] {
  const grows = sections.some(hasGrowing);
  const isHigher = grows ? isGrowing : (block: BlockPlan): boolean => block.type === "tiles";
  const blocks = sections.flatMap((each) => each.blocks).filter(isHigher);
  if (blocks.length === 0) return [...sections];
  const spare = Math.max(0, room - stackedSections(sections));
  const equal = Math.floor(spare / blocks.length);
  // Rings alone take all of it and stand in the middle.
  const isAlone = sections.every((each) => each.blocks.every(({ type }) => type === "rings"));
  const ringMore = (block: BlockPlan): number =>
    block.type === "rings" ? Math.min(equal, isAlone ? Infinity : block.most - block.height) : 0;
  const others = blocks.filter(({ type }) => type !== "rings").length;
  const share = Math.floor((spare - sum(blocks.map(ringMore))) / Math.max(1, others));
  const more = Math.min(share, grows ? Math.floor(width * GROWTH_MAX_SHARE) : TILE_STRETCH);
  return sections.map((each) =>
    section(
      each.blocks.map((block) => {
        if (!isHigher(block)) return block;
        return { ...block, height: block.height + (block.type === "rings" ? ringMore(block) : more) };
      }),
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
function placeValues(card: CardView, width: number, height: number, fit: Fit): CardContent {
  for (let count = sectionColumns(card, width, fit).flat().length; ; count -= 1) {
    const columns = sectionColumns(card, width, fit, count);
    const missing = card.fields.length - sum(columns.flat().map((each) => each.fields));
    const columnWidth = columns.length > 1 ? halfOf(width) : width;
    const lists = listsOf(card, columnWidth);
    const titled = height - TITLE_LINE;
    const grow = (within: number): (readonly Section[])[] =>
      columns.map((sections) => growLists(sections, lists, within));
    let room = card.title === "" && missing === 0 ? height : titled;
    let grown = grow(room);
    // The number of the missing entries stands in the line of the title, unless their list has a name.
    if (room > titled && missingEntries(grown, lists).untold > 0) {
      room = titled;
      grown = grow(room);
    }
    // The first value always stays: a card without any says nothing.
    if (count > 1 && grown.some((sections) => stackedSections(sections) > room)) continue;
    const entries = missingEntries(grown, lists);
    const stretched = grown.map((sections) =>
      stretch(sections.some(hasGrowing) ? sections : enlarge(sections, card, columnWidth, room), width, room),
    );
    const gaps = stretched
      .filter((sections) => sections.length > 1)
      .map((sections) => SECTION_GAP + (room - stackedSections(sections)) / (sections.length - 1));
    const gap = Math.floor(Math.min(SECTION_GAP_MAX, ...gaps));
    return {
      columns: stretched,
      gap: Math.max(SECTION_GAP, gap),
      hidden: missing + entries.all,
      more: missing + entries.untold,
      dropped: missing,
    };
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
  const dot = view.dot === null ? 0 : 1;
  const characters = [...view.text].reduce((total, each) => total + (/[%MW@]/.test(each) ? 1.7 : 1), dot);
  const widest = (width / (characters * CHAR.large)) * FIGURE_SIZE;
  const size = Math.floor(Math.min(ALONE_MAX_SIZE, widest, (room - label) * ALONE_SHARE));
  const block: BlockPlan = { type: "figure", field: 0, height: room, size, alone: true };
  return { columns: [[{ blocks: [block] }]], gap: SECTION_GAP, hidden: 0, more: 0, dropped: 0 };
}

/** A value or a list without any room is worse than any number of entries without room. */
const DROPPED_LOSS = 1e6;

/** An attribute without room is as bad as this many entries. */
const CUT_LOSS = 3;

/**
 * How many attributes of the lists of a card have no room.
 * @param content the content of the card
 * @returns their number
 */
const cutOf = (content: Pick<CardPlan, "columns">): number =>
  sum(
    content.columns.flat().map(({ blocks }) => sum(blocks.map((block) => ("cut" in block ? block.cut : 0)))),
  );

/**
 * The entries each list of a card shows.
 * @param content the content of the card
 * @param field the index of the list
 * @returns their number, 0 without the list
 */
const shownOf = (content: Pick<CardPlan, "columns">, field: number): number =>
  sum(
    content.columns
      .flat()
      .flatMap(({ blocks }) =>
        blocks.map((block) => ("shown" in block && block.field === field ? block.shown : 0)),
      ),
  );

/** The least share of the entries of a list that is left when a wish takes their room. */
const LEAST_ENTRIES_SHARE = 0.5;

/**
 * Whether the wishes for a card are worth what they cost: every value and attribute stays, of the entries of each list
 * at least half, and the values are as large as they should be.
 * @param card the card with its wishes
 * @param content its content with them
 * @param plain its content without them
 * @returns true when they are
 */
export function areWishesMet(card: CardView, content: CardContent, plain: CardContent): boolean {
  if (content.dropped > plain.dropped || cutOf(content) > cutOf(plain)) return false;
  return card.fields.every((view, field) => {
    if (view.entries !== null) return shownOf(content, field) >= shownOf(plain, field) * LEAST_ENTRIES_SHARE;
    return hasWantedSize(view, field, content);
  });
}

/**
 * How much of a card is lost.
 * @param content the content of the card
 * @returns a number to compare it with another content
 */
export const lossOf = (content: Pick<CardPlan, "columns" | "dropped" | "hidden">): number => {
  const { dropped, hidden } = content;
  return dropped * DROPPED_LOSS + hidden + cutOf(content) * CUT_LOSS;
};

/**
 * The height of what is in a card.
 * @param content the content
 * @param isTitled whether it has the line of the title
 * @returns the height, without the padding
 */
function contentHeight(content: Pick<CardContent, "columns" | "gap">, isTitled: boolean): number {
  const { columns, gap } = content;
  const heights = columns.map((sections) =>
    stacked(
      sections.map(({ blocks }) =>
        stacked(
          blocks.map((block) => block.height),
          BLOCK_GAP,
        ),
      ),
      gap,
    ),
  );
  return (isTitled ? TITLE_LINE : 0) + Math.max(0, ...heights);
}

/**
 * Place the content of a card.
 * @param box the card
 * @param height its height inside
 * @returns the content; the last values are left out when there is no room for them even with a small first one
 */
export function placeCard(box: CardBox, height: number): CardContent {
  const { card, width } = box;
  const [only, second] = card.fields;
  const room = height - (card.title === "" ? 0 : TITLE_LINE);
  const isAlone = only && !second && isSmall(only) && isLarge(only, 0);
  if (isAlone && (!only.prose || only.size === "large") && room >= ALONE_HEIGHT) {
    return placeAlone(only, width, room);
  }
  const usual = placeValues(card, width, height, "least");
  const fits = contentHeight(usual, card.title !== "" || usual.more > 0) <= height;
  if (usual.hidden === 0 && fits) return usual;
  const compact = placeValues(card, width, height, "compact");
  return lossOf(compact) < lossOf(usual) || !fits ? compact : usual;
}

/** How much a value on a card is worth beside the entries of its lists. */
const VALUE_WORTH = 100;

/** The same for a first value that is written large. */
const LARGE_WORTH = 1;

/**
 * What can be seen of a card. Each further entry of a list is worth less than the one before, so that no long list
 * takes the room of a short one.
 * @param box the card
 * @param height its height
 * @returns a number to compare it with another height
 */
export function worthOf(box: CardBox, height: number): number {
  const { columns, dropped, hidden } = placeCard(box, height - CARD_PAD_Y);
  const large = columns[0]?.[0]?.blocks[0]?.type === "figure" ? LARGE_WORTH : 0;
  const entries = sum(box.card.fields.map(({ entries: list }) => list?.total ?? 0));
  return large + Math.log2(1 + Math.max(0, entries - (hidden - dropped))) - dropped * VALUE_WORTH;
}

/**
 * The height a card needs for its first value, and for the line that tells how many others are missing.
 * @param box the card
 * @returns the height
 */
export function firstHeight(box: CardBox): number {
  const { card, width } = box;
  const first = cardHeight(box, "compact", 1);
  const isAlone = cardHeight(box, "compact") === first;
  // A title line that is counted already tells about the other values as well.
  return isAlone || hasTitleLine(card, sectionColumns(card, width, "compact", 1), width)
    ? first
    : first + TITLE_LINE;
}
