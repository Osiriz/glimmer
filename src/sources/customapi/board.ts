/**
 * Divides the display between the cards of the Custom API source and places their values. A pure function, so the page
 * that draws the cards and the form that says whether everything fits come to the same result. Without zod, because the
 * card page bundles this file.
 *
 * What is wanted: everything visible, as large as possible. So the largest text size is taken with which all cards fit
 * in one of the possible divisions into columns. When even the smallest does not hold them all, the last values of a
 * card are left out and counted, never cut.
 *
 * The lists are placed in boardLists.ts; what both have in common is in boardPlan.ts.
 *
 * All sizes are layout pixels of the 3.5" display at text size 1; the page enlarges them by {@link BoardPlan.scale}.
 * The heights are those of card.css: change both (card/markup.test.ts compares them).
 */

import { displayScale } from "../../shared/display/displayScale";
import { PLACEHOLDER } from "../../sourcekit/format";
import {
  ROW_MIN_WIDTH,
  entriesSection,
  listsOf,
  listIn,
  hasRoomForCells,
  keepsCells,
  growLists,
  missingEntries,
} from "./boardLists";
import type { ListBox } from "./boardLists";
import {
  COLUMN_GAP,
  SECTION_GAP,
  BLOCK_GAP,
  LINE_HEIGHT,
  TILE_GAP,
  CHAR,
  sum,
  stacked,
  section,
  stackedSections,
  hasPlot,
} from "./boardPlan";
import type { BlockPlan, SectionPlan, Fit, Section } from "./boardPlan";
import type { CardView, FieldView } from "./view";

/** A room in layout pixels. */
export interface Room {
  readonly width: number;
  readonly height: number;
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
  /** Values and entries without room. */
  readonly hidden: number;
  /** Those of them that are told beside the title: the entries of a list with a name are told there. */
  readonly more: number;
  /** The values and lists without any room. */
  readonly dropped: number;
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
const TITLE_HEIGHT = 18;
const SECTION_GAP_MAX = 14;
const FIGURE_HEIGHT = 30;
const FIGURE_SIZE = 26;
const FIGURE_SMALL_SIZE = 18;

/** A value that has a card for itself: from this height on, and its largest size. */
const ALONE_HEIGHT = 60;
const ALONE_MAX_SIZE = 110;
/** The size of its text as a share of the height. */
const ALONE_SHARE = 0.7;
const BAR_HEIGHT = 9;

/** The least height of a graph, and the one it should have. */
const PLOT_HEIGHT = { all: 64, wanted: 64, least: 40, compact: 28 } as const;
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

/** The largest size of a first value that takes the height that is left. */
const FIGURE_MAX_SIZE = 44;

/** What the padding and the border of a tile take. */
const TILE_PAD_X = 14;
const ROW_LEAST_WIDTH = 150;

/** The divisions into columns by the number of cards; the first of three cards is as high as the other two. */
const COLUMNS = [[1], [1, 2], [1, 2, 3], [1, 2, 4]] as const;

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
const isSmall = (view: FieldView): boolean =>
  view.graph === null && view.fill === null && view.entries === null;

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
    const dot = view.dot === null ? 0 : 14;
    const name = view.label.length * CHAR.tileLabel + (isDot(view) ? dot : 0);
    const text = Math.max(view.text.length * CHAR.tile + dot, name) + TILE_PAD_X;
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
    const isDots = tiles.every(({ field }) =>
      fields.some((each) => each.field === field && isDot(each.view)),
    );
    const height = isDots ? DOTS_HEIGHT : TILE_HEIGHT;
    return section([{ type: "tiles", height, columns, tiles: filled }], tiles.length);
  });
}

/**
 * The sections of a card: the first value large, then graphs, bars, longer texts and lists, then the others as tiles.
 * @param fields the values
 * @param width the width of the card
 * @param fit how high the graphs are
 * @returns the sections
 */
function valueSections(fields: readonly FieldView[], width: number, fit: Fit): Section[] {
  const sections: Section[] = [];
  const small: { field: number; view: FieldView }[] = [];
  fields.forEach((view, field) => {
    if (view.entries !== null) {
      sections.push(entriesSection({ field, label: view.label, list: view.entries, width }, fit));
    } else if (field === 0 && view.dot === null) sections.push(firstSection(view, width, fit));
    else if (view.graph !== null || view.fill !== null) {
      sections.push(numberSection(field, view, { type: "line", field, height: LINE_HEIGHT }, fit));
    } else if (view.prose && view.text.length * CHAR.tile + TILE_PAD_X > width) {
      sections.push(proseSection(field, view, width));
    } else small.push({ field, view });
  });
  return [...sections, ...tileSections(small, width)];
}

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
        return each.height + (hasPlot(each) ? PLOT_HEIGHT.wanted : 0);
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
  const half = (width - COLUMN_GAP) / 2;
  const isWide = width >= TWO_COLUMNS_FROM && hasRoomForCells(card, half);
  const wide = isWide ? valueSections(card.fields, half, fit).slice(0, count) : [];
  if (wide.length >= 2) return intoColumns(wide, listsOf(card, half));
  return [valueSections(card.fields, width, fit).slice(0, count)];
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
  const columns = sectionColumns(card, width, fit, count);
  const title = hasTitleLine(card, columns, width) ? TITLE_HEIGHT + SECTION_GAP : 0;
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
const wishOf = (box: CardBox, fit: Fit): number => Math.max(0, cardHeight(box, "all") - cardHeight(box, fit));

/**
 * How much height a card can use when every wish is fulfilled.
 * @param box the card
 * @returns any height for a graph, nothing for the others
 */
const plotWish = (box: CardBox): number =>
  box.card.fields.some(({ graph }) => graph !== null) ? Infinity : 0;

/**
 * How much higher a card has to be for a large first value, which comes before more entries of a list.
 * @param fit how large it is drawn
 * @returns the height beyond the one it needs, by card
 */
const figureWish =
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
function stretchWish(box: CardBox, fit: Fit): number {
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
 * Write the first value of a card larger when there is height left.
 * @param sections the sections of a column
 * @param card the card
 * @param width the width of the column
 * @param room the height of the column
 * @returns the sections
 */
function enlarge(sections: readonly Section[], card: CardView, width: number, room: number): Section[] {
  const spare = room - stackedSections(sections);
  return sections.map((each) => {
    const [head, ...others] = each.blocks;
    if (head?.type !== "figure" || head.size < FIGURE_SIZE) return each;
    const view = card.fields[head.field] as FieldView;
    // A large dash says no more than a small one.
    if (view.text === PLACEHOLDER) return each;
    const label = view.label === "" ? 0 : view.label.length * CHAR.label + 8;
    const widest = ((width - label) / (view.text.length * CHAR.large)) * FIGURE_SIZE;
    const highest = ((FIGURE_HEIGHT + spare) / FIGURE_HEIGHT) * FIGURE_SIZE;
    const size = Math.floor(Math.max(FIGURE_SIZE, Math.min(FIGURE_MAX_SIZE, widest, highest)));
    const height = Math.floor((size * FIGURE_HEIGHT) / FIGURE_SIZE);
    return section([{ ...head, size, height }, ...others], each.fields);
  });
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
function placeValues(card: CardView, width: number, height: number, fit: Fit): CardContent {
  const half = (width - COLUMN_GAP) / 2;
  for (let count = sectionColumns(card, width, fit).flat().length; ; count -= 1) {
    const columns = sectionColumns(card, width, fit, count);
    const missing = card.fields.length - sum(columns.flat().map((each) => each.fields));
    const lists = listsOf(card, columns.length > 1 ? half : width);
    const titled = height - TITLE_HEIGHT - SECTION_GAP;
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
    const within = columns.length > 1 ? half : width;
    const stretched = grown.map((sections) =>
      stretch(sections.some(hasPlot) ? sections : enlarge(sections, card, within, room), width, room),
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
  const characters = [...view.text].reduce((total, each) => total + (/[%MW@]/.test(each) ? 1.7 : 1), 0);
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
 * How much of a card is lost.
 * @param content the content of the card
 * @returns a number to compare it with another content
 */
const lossOf = (content: Pick<CardPlan, "columns" | "dropped" | "hidden">): number => {
  const { columns, dropped, hidden } = content;
  const cut = sum(
    columns.flat().map(({ blocks }) => sum(blocks.map((block) => ("cut" in block ? block.cut : 0)))),
  );
  return dropped * DROPPED_LOSS + hidden + cut * CUT_LOSS;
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
  return (isTitled ? TITLE_HEIGHT + SECTION_GAP : 0) + Math.max(0, ...heights);
}

/**
 * Place the content of a card.
 * @param box the card
 * @param height its height inside
 * @returns the content; the last values are left out when there is no room for them even with a small first one
 */
function placeCard(box: CardBox, height: number): CardContent {
  const { card, width } = box;
  const [only, second] = card.fields;
  const room = height - (card.title === "" ? 0 : TITLE_HEIGHT + SECTION_GAP);
  if (only && !second && only.dot === null && !only.prose && isSmall(only) && room >= ALONE_HEIGHT) {
    return placeAlone(only, width, room);
  }
  const usual = placeValues(card, width, height, "least");
  const fits = contentHeight(usual, card.title !== "" || usual.more > 0) <= height;
  if (usual.hidden === 0 && fits) return usual;
  const compact = placeValues(card, width, height, "compact");
  return lossOf(compact) < lossOf(usual) || !fits ? compact : usual;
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

/**
 * How much a card may be narrowed: three tiles stay in a row, only two, or just every attribute of a list; `kept`: as
 * many of them as with the usual text size.
 */
type Width = "roomy" | "narrow" | "cells" | "kept" | "any";

/** On a high display with little to show, larger texts are worth more than three tiles in a row: below this share. */
const LITTLE_SHARE = 0.5;

/**
 * Whether a card is wide enough for a larger text: the first value beside its whole name, some tiles in a row, a list
 * with room for its names.
 * @param box the card
 * @param demand how much room it should have
 * @param usual its width in the smallest text size
 * @returns true when nothing is squeezed
 */
function isWideEnough(box: CardBox, demand: Width, usual: number): boolean {
  const { card, width } = box;
  if (demand === "any") return true;
  if (demand === "kept") return keepsCells(card, width, usual);
  if (!hasRoomForCells(card, width)) return false;
  if (demand === "cells") return true;
  const hasList = card.fields.some(({ entries }) => entries !== null);
  if (hasList && width < (demand === "roomy" ? ROW_MIN_WIDTH : ROW_LEAST_WIDTH)) return false;
  const [first] = card.fields;
  if (first && first.entries === null && first.dot === null && !first.prose && !isRoomy(first, width))
    return false;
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
 * @param usualRoom the room at the smallest text size
 * @returns the division, null when the columns are too narrow
 */
function attempt(
  cards: readonly CardView[],
  room: Room,
  columns: number,
  fit: Fit,
  demand: Width,
  usualRoom = room,
): Attempt | null {
  const width = (room.width + CARD_GAP) / columns - CARD_GAP - CARD_PAD_X;
  const usual = (usualRoom.width + CARD_GAP) / columns - CARD_GAP - CARD_PAD_X;
  if (width < CARD_MIN_WIDTH && columns > 1) return null;
  const boxes = cards.map((card, index) => ({ card, width, ...placeOf(index, cards.length, columns) }));
  if (!boxes.every((box) => isWideEnough(box, demand, usual))) return null;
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
function worthOf(box: CardBox, height: number): number {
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
function firstHeight(box: CardBox): number {
  const { card, width } = box;
  const first = cardHeight(box, "compact", 1);
  const isAlone = card.title !== "" || cardHeight(box, "compact") === first;
  // A title line that is counted already tells about the other values as well.
  return isAlone || hasTitleLine(card, sectionColumns(card, width, "compact", 1), width)
    ? first
    : first + TITLE_HEIGHT + SECTION_GAP;
}

/** The steps in which rows of cards are made higher while not everything fits. */
const HEIGHT_STEP = 6;

/**
 * The heights of the rows when not everything fits: each card gets the room for its first value, then always the row
 * with which the most can be seen for its height.
 * @param tried the division
 * @param height the height of the room
 * @returns the heights of the rows; more than the room when the first values alone are too high
 */
function scarceHeights(tried: Attempt, height: number): number[] {
  const { needs, boxes } = tried;
  const heights = needs.map((need, row) =>
    Math.min(need, Math.max(...boxes.filter((box) => box.row === row).map(firstHeight))),
  );
  const known = new Map<string, number>();
  const worth = (rows: readonly number[], row: number): number =>
    sum(
      boxes.map((box, index) => {
        if (row < box.row || row >= box.row + box.rowSpan) return 0;
        const own = stacked(rows.slice(box.row, box.row + box.rowSpan), CARD_GAP);
        const key = `${index} ${own}`;
        const value = known.get(key) ?? worthOf(box, own);
        known.set(key, value);
        return value;
      }),
    );
  let spare = Math.max(0, height - stacked(heights, CARD_GAP));
  for (;;) {
    let best = { row: -1, more: 0, gain: 0 };
    for (const row of heights.keys()) {
      const before = worth(heights, row);
      for (let more = HEIGHT_STEP; more <= spare; more += HEIGHT_STEP) {
        const higher = heights.map((each, index) => (index === row ? each + more : each));
        const gain = (worth(higher, row) - before) / more;
        if (gain > best.gain) best = { row, more, gain };
      }
    }
    if (best.row < 0) break;
    heights[best.row] = (heights[best.row] as number) + best.more;
    spare -= best.more;
  }
  return heights.map((each) => Math.floor(each + spare / heights.length));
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
  if (spare < 0) return scarceHeights(tried, height);
  const heights = [...needs];
  for (const wish of [
    figureWish(fit),
    (box: CardBox) => wishOf(box, fit),
    plotWish,
    (box: CardBox) => stretchWish(box, fit),
  ]) {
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
 * How much of a page is lost.
 * @param plan the plan
 * @returns the sum of its cards
 */
const planLoss = (plan: BoardPlan): number => sum(plan.cards.map(lossOf));

/** Low graphs, or a small first value with even lower ones, are as bad as this many entries without room. */
const FIT_LOSS = { wanted: 0, least: 1, compact: 4 } as const;

/**
 * The plan that leaves out the least, of equal ones the first.
 * @param plans the plans with what they lose, one or more
 * @returns the plan
 */
function leastLoss(plans: readonly { readonly plan: BoardPlan; readonly loss: number }[]): BoardPlan {
  const least = Math.min(...plans.map(({ loss }) => loss));
  return (plans.find(({ loss }) => loss === least) as (typeof plans)[number]).plan;
}

/**
 * Divide the page below the header.
 * @param cards the cards
 * @param room the room
 * @param landscape whether cards rather stand side by side
 * @returns the plan
 */
export function planBoard(cards: readonly CardView[], room: Room, landscape: boolean): BoardPlan {
  const plan = divide(cards, room, landscape);
  if (stacked(plan.rows, CARD_GAP) <= room.height) return plan;
  // Too high even with one value each: the lists of the cards with a title give up the lines with their names.
  return divide(cards.map(withoutListNames), room, landscape);
}

/**
 * A card whose lists have no lines of their own for their names; what is missing is told in the line of the title.
 * @param card the card
 * @returns the card, unchanged without a title
 */
function withoutListNames(card: CardView): CardView {
  if (card.title === "") return card;
  return {
    ...card,
    fields: card.fields.map((view) => (view.entries === null ? view : { ...view, label: "" })),
  };
}

/**
 * Find the best division of the page.
 * @param cards the cards
 * @param room the room
 * @param landscape whether cards rather stand side by side
 * @returns the plan
 */
function divide(cards: readonly CardView[], room: Room, landscape: boolean): BoardPlan {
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
   * The division with the largest text with which everything fits, every attribute of the lists included.
   * @param demand how wide the cards have to be at a size above 1
   * @returns the division, its text size and the share of the height it needs; null when not everything fits
   */
  const largest = (demand: Width): Fitting | null => {
    for (const scale of SCALES) {
      const { height } = at(scale);
      for (const columns of order) {
        const tried = attempt(cards, at(scale), columns, "wanted", scale > 1 ? demand : "cells");
        const need = tried === null ? Infinity : stacked(tried.needs, CARD_GAP);
        if (tried !== null && need <= height) return { tried, scale, share: need / height };
      }
    }
    return null;
  };
  let found = largest("roomy");
  if (found !== null && found.share < LITTLE_SHARE) found = largest("narrow");
  if (found !== null) return finish(found.tried, found.scale);

  // Not everything fits: the division that leaves out the least, as long as its cards have room at all.
  const plans = (["wanted", "least", "compact"] as const).flatMap((fit) =>
    order.flatMap((columns) => {
      const tried = attempt(cards, room, columns, fit, "any");
      // Without room for all, the heights come out the same however large the cards should be: once is enough.
      const isScarce = tried !== null && stacked(tried.needs, CARD_GAP) > room.height;
      if (tried === null || (isScarce && fit !== "wanted")) return [];
      const each = finish(tried, 1);
      return [{ plan: each, loss: planLoss(each) + FIT_LOSS[fit] }];
    }),
  );
  const usable = plans.filter(({ plan }) => stacked(plan.rows, CARD_GAP) <= room.height);
  const best = leastLoss(usable.length > 0 ? usable : plans);
  // A larger text when that costs nothing more.
  for (const scale of SCALES) {
    const tried = scale > 1 ? attempt(cards, at(scale), best.columns, "wanted", "kept", room) : null;
    if (tried === null || stacked(tried.needs, CARD_GAP) > at(scale).height) continue;
    const larger = finish(tried, scale);
    if (planLoss(larger) <= planLoss(best)) return larger;
  }
  return best;
}
