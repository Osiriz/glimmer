/**
 * What of the sensor cards has room on the display (LibreHardwareMonitor, Beszel): the size of the head, the height of the
 * graphs and the blocks below them. Pure, for the card pages; the heights are those of `card/meterCard.css`.
 */

import { BASE_LONG_SIDE, isLowUprightPage } from "../shared/display/displayScale";

/** The sizes of the head (title, percentage, first bar) in meterCard.css: one step for all cards on the screen. */
export type HeadStep = "s" | "m" | "l" | "xl" | "xxl";

/** What a card has and the room its content box has, in layout pixels. */
export interface CardBox {
  readonly height: number;
  readonly width: number;
  /** The block below the graph: the thread strip (CPU), the second bar (GPU, RAM) or nothing. */
  readonly second: "threads" | "bar" | null;
  /** How many tiles it has, and how many of them are extras (the last ones). */
  readonly tiles: number;
  readonly extras: number;
  /** How many rows of further GPUs or adapters it has. */
  readonly others: number;
}

/** What a card shows below its head. */
export interface CardPlan {
  /** The height of the graph with its legend and the gap above it, 0 without a graph. */
  readonly graphHeight: number;
  readonly second: boolean;
  /** How many tiles are shown, in how many columns and rows. */
  readonly tiles: number;
  readonly columns: number;
  readonly rows: number;
  readonly others: number;
}

/** The layout of all cards on the screen. */
export interface ScreenPlan {
  readonly step: HeadStep;
  /** Whether the cards are too low for anything below the head. */
  readonly headOnly: boolean;
  readonly cards: readonly CardPlan[];
}

/** The height of the head in each step (title, percentage, first bar and their gaps in meterCard.css). */
const HEAD_HEIGHT: Readonly<Record<HeadStep, number>> = { s: 64, m: 68, l: 86, xl: 124, xxl: 250 };
/** The least heights of the blocks below the head, each with the gap above it (meterCard.css). */
const SECOND_HEIGHT = 30;
const TILE_ROW_HEIGHT = 40;
const OTHER_HEIGHT = 46;
/** The legend of the graph with its gaps, and the least height of the plot below it. */
const LEGEND_HEIGHT = 21;
const MIN_PLOT = 46;
/** The least width of a tile with its gap: "11.50 GHz" fits. */
const TILE_WIDTH = 76;
/** The least content height of a card with a graph (with the head of step "m"). */
const MIN_GRAPH_CARD = HEAD_HEIGHT.m + LEGEND_HEIGHT + MIN_PLOT;
/** The share of the card the thread strip of the CPU takes beside a graph, when that is more than its least height. */
const STRIP_SHARE = 0.1;
/** Cards of the same height get plots of the same height when their blocks below differ by no more than this
    (a card without any block below the plot keeps the room for the plot). */
const EVEN_OUT = 48;
/** The share of the card the plot keeps before the tiles, the extra tiles and the other rows may take room. */
const PLOT_SHARE = { tiles: 0.3, extras: 0.34, others: 0.4 } as const;

/**
 * The size of the head: chosen for the lowest card on the screen, so it is the same in all of them.
 * @param height the content height of the lowest card
 * @param width the content width of the cards
 * @param graph whether the cards draw their graph (it needs the room more than big figures)
 * @returns the step
 */
function headStep(height: number, width: number, graph: boolean): HeadStep {
  if (!graph && height >= 700) return "xxl";
  if (height >= (graph ? 520 : 300) && width >= 264) return "xl";
  if (height >= (graph ? 300 : 200) && width >= 200) return "l";
  // Between them the smaller figure leaves the room for a block below it.
  const headOnly = height < HEAD_HEIGHT.s + SECOND_HEIGHT;
  return height >= (headOnly ? HEAD_HEIGHT.m : 114) ? "m" : "s";
}

/**
 * How many columns a number of tiles needs so that every row is full or nearly full.
 * @param tiles the number of tiles
 * @param width the content width of the card
 * @returns the columns, for example 3 for five tiles that do not fit in one row
 */
function tileColumns(tiles: number, width: number): number {
  const most = Math.max(1, Math.floor((width + 6) / TILE_WIDTH));
  return Math.ceil(tiles / Math.ceil(tiles / most));
}

/** The blocks of a card that fit, with the least height they need together. */
type Foot = Omit<CardPlan, "graphHeight" | "rows"> & { readonly height: number };

/**
 * The blocks below the head and the graph that fit, the most important first: the second block, the tiles,
 * the extra tiles, the other GPUs or adapters.
 * @param box the card
 * @param room the height below the head (and the legend)
 * @param graph whether the plot needs its share of it
 * @param withTiles whether the card may show its tiles
 * @returns the blocks
 */
function foot(box: CardBox, room: number, graph: boolean, withTiles: boolean): Foot {
  const fits = (height: number, share: number): boolean =>
    height + (graph ? Math.max(MIN_PLOT, box.height * share) : 0) <= room;
  const tilesHeight = (tiles: number): number =>
    tiles === 0 ? 0 : Math.ceil(tiles / tileColumns(tiles, box.width)) * TILE_ROW_HEIGHT;
  const strip = graph && box.second === "threads" ? box.height * STRIP_SHARE : 0;
  const secondHeight = Math.max(SECOND_HEIGHT, strip);
  const second = box.second !== null && fits(secondHeight, PLOT_SHARE.tiles);
  const base = second ? secondHeight : 0;
  let tiles = 0;
  if (withTiles && fits(base + tilesHeight(box.tiles - box.extras), PLOT_SHARE.tiles)) {
    tiles = fits(base + tilesHeight(box.tiles), PLOT_SHARE.extras) ? box.tiles : box.tiles - box.extras;
  } else if (withTiles && !graph && box.second === "bar" && base + TILE_ROW_HEIGHT <= room) {
    // A narrow card without a graph: one full row of tiles instead of a hole (the CPU has its strip there).
    tiles = Math.floor((box.width + 6) / TILE_WIDTH);
  }
  let height = base + tilesHeight(tiles);
  let others = 0;
  while (tiles === box.tiles && others < box.others && fits(height + OTHER_HEIGHT, PLOT_SHARE.others)) {
    others++;
    height += OTHER_HEIGHT;
  }
  return { second, tiles, columns: tileColumns(Math.max(1, tiles), box.width), others, height };
}

/**
 * Arrange the cards of a display larger than the 3.5" (which has fixed layouts in meterCard.css). The head is the same
 * in all cards, so what stands side by side starts at the same height; below it every card fills its own height,
 * and cards of the same height are arranged alike.
 * @param boxes the cards with a head on the screen
 * @param lowest the content height of the lowest card on the screen, the lists included
 * @param history whether the cards have a history to draw
 * @param plotLimit the most height a plot may have
 * @returns the step of the head and the blocks of every card, in the order of the boxes
 */
export function planCards(
  boxes: readonly CardBox[],
  lowest: number,
  history: boolean,
  plotLimit: number,
): ScreenPlan {
  const width = Math.min(...boxes.map((box) => box.width));
  const step = headStep(lowest, width, history);
  const hasGraph = (box: CardBox): boolean => history && box.height >= MIN_GRAPH_CARD;
  const room = (box: CardBox): number => box.height - HEAD_HEIGHT[step] - (hasGraph(box) ? LEGEND_HEIGHT : 0);
  const sameHeight = (box: CardBox, other: CardBox): boolean => Math.abs(box.height - other.height) < 1;
  // Beside a graph, cards of the same height show their tiles together or not at all.
  const noTiles = boxes.filter(
    (box) => hasGraph(box) && box.tiles > 0 && foot(box, room(box), true, true).tiles === 0,
  );
  const feet = boxes.map((box) => ({
    box,
    blocks: foot(box, room(box), hasGraph(box), !noTiles.some((other) => sameHeight(box, other))),
  }));
  const cards = feet.map(({ box, blocks: { height, ...blocks } }): CardPlan => {
    const even = feet
      .filter((other) => sameHeight(box, other.box))
      .map((other) => other.blocks.height)
      .filter((other) => height > 0 && other - height <= EVEN_OUT);
    const plot = hasGraph(box) ? Math.min(room(box) - Math.max(height, ...even), plotLimit) : 0;
    let { columns } = blocks;
    let rows = Math.ceil(blocks.tiles / columns);
    // The thread strip takes the free room of its card, otherwise the tiles do: in more rows when they get high.
    if (!(blocks.second && box.second === "threads")) {
      const tilesRoom = room(box) - plot - (blocks.second ? SECOND_HEIGHT : 0) - blocks.others * OTHER_HEIGHT;
      while (columns > 1 && tilesRoom / rows > box.width / columns) {
        rows++;
        columns = Math.ceil(blocks.tiles / rows);
      }
    }
    return { ...blocks, columns, rows, graphHeight: hasGraph(box) ? plot + LEGEND_HEIGHT : 0 };
  });
  return { step, headOnly: lowest < HEAD_HEIGHT.s + SECOND_HEIGHT, cards };
}

/** The rows of the list card. */
export interface RowsPlan {
  /** How many are shown, in how many columns. */
  readonly shown: number;
  readonly columns: number;
  /** The factor the rows are enlarged by. */
  readonly zoom: number;
  /** The gap above every row in layout pixels. */
  readonly gap: number;
}

/** The height of a row in meterCard.css and the least and the largest gap above it. */
const ROW_HEIGHT = 40;
const ROW_GAP = { least: 3, normal: 8, most: 36 } as const;
/** The least width of a column. */
const ROW_WIDTH = 270;
/** The width a row needs per factor of its size, so the usual names are not cut. */
const ROW_NAME_WIDTH = 190;
/** How much the rows may grow: beside other cards their names stay close to the size of the card titles. */
const ROW_ZOOM = { beside: 1.35, alone: 2 } as const;

/**
 * Arrange the rows of the list card on a display larger than the 3.5": as many as fit, in more columns only
 * when one is not enough, then larger rows and gaps, so that the last row ends at the bottom of the card.
 * @param count the number of rows
 * @param box the content box of the card in layout pixels
 * @param step the size of the head
 * @param alone whether it is the only card on the screen
 * @returns the arrangement
 */
export function planRows(
  count: number,
  box: Pick<CardBox, "width" | "height">,
  step: HeadStep,
  alone: boolean,
): RowsPlan {
  const room = box.height - (step === "xl" || step === "xxl" ? 22 : 18);
  const most = Math.max(1, Math.floor(room / (ROW_HEIGHT + ROW_GAP.least)));
  const columns = Math.min(
    Math.max(1, Math.ceil(count / most)),
    Math.max(1, Math.floor(box.width / ROW_WIDTH)),
  );
  const shown = Math.min(count, most * columns);
  const rows = Math.max(1, Math.ceil(shown / columns));
  const largest = Math.min(alone ? ROW_ZOOM.alone : ROW_ZOOM.beside, box.width / columns / ROW_NAME_WIDTH);
  const zoom = Math.max(1, Math.min(largest, room / rows / (ROW_HEIGHT + ROW_GAP.normal)));
  return { shown, columns, zoom, gap: Math.min(ROW_GAP.most, room / rows - ROW_HEIGHT * zoom) };
}

/** The most cards an upright page lower than the 3.5" has room for. */
const LOW_UPRIGHT_CARDS = 3;

/**
 * The cards of a layout that have room on the display: a square or other low upright display shows the first three.
 * @param layout the card ids in the user's order
 * @param width the width of the page in device pixels
 * @param height the height of the page in device pixels
 * @returns the card ids to show
 */
export function cardsWithRoom(layout: readonly string[], width: number, height: number): readonly string[] {
  return isLowUprightPage(width, height) ? layout.slice(0, LOW_UPRIGHT_CARDS) : layout;
}

/**
 * Whether the display has the fixed layouts of the 3.5" (also the round 2.1" with 480x480).
 * @param width the width of the page in device pixels
 * @param height the height of the page in device pixels
 * @returns true up to a long side of 480 pixels
 */
export function isSmallDisplay(width: number, height: number): boolean {
  return Math.max(width, height) <= BASE_LONG_SIDE;
}

/**
 * The most height a plot may have. It changes with every poll, and the displays up to 7" have a slow serial
 * connection: there it is 30 % of the display's height (D57). A larger display has no limit, not even the serial 8.8"
 * (Rev C), whose speed nobody has measured.
 * @param width the width of the page in device pixels
 * @param height the height of the page in device pixels
 * @param zoom the factor the page is enlarged by (displayScale)
 * @returns the height in layout pixels
 */
export function plotLimitOf(width: number, height: number, zoom: number): number {
  const large = Math.min(width, height) >= 640 || Math.max(width, height) >= 1280;
  return large ? Infinity : (height / zoom) * 0.3;
}
