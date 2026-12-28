/**
 * Divides the display between the cards of the Custom API source and places their values. A pure function, so the page
 * that draws the cards and the form that says whether everything fits come to the same result. Without zod, because the
 * card page bundles this file.
 *
 * What is wanted: everything visible, as large as possible. So the largest text size is taken with which all cards fit
 * in one of the possible divisions into columns. When even the smallest does not hold them all, the last values of a
 * card are left out and counted, never cut.
 *
 * What is in a card is placed in boardCard.ts, its lists in boardLists.ts; what they have in common is in boardPlan.ts.
 *
 * All sizes are layout pixels of the 3.5" display at text size 1; the page enlarges them by {@link BoardPlan.scale}.
 * The heights are those of card.css: change both (card/markup.test.ts compares them).
 */

import { displayScale } from "../../shared/display/displayScale";
import {
  CARD_PAD_Y,
  cardHeight,
  figureWish,
  firstHeight,
  isRoomy,
  isRing,
  isSmall,
  lossOf,
  placeCard,
  growthWish,
  stretchWish,
  tilesInRow,
  wishOf,
  worthOf,
} from "./boardCard";
import type { CardBox, CardPlan, Place } from "./boardCard";
import { hasRoomForCells, keepsCells, ROW_MIN_WIDTH } from "./boardLists";
import { stacked, sum } from "./boardPlan";
import type { Fit } from "./boardPlan";
import type { CardView } from "./view";

/** A room in layout pixels. */
export interface Room {
  readonly width: number;
  readonly height: number;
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

/** What the padding and the border of a card take from its width. */
const CARD_PAD_X = 26;

/** The least width inside a card. */
const CARD_MIN_WIDTH = 150;

/** The least width of a card with a list when a larger text squeezes it. */
const ROW_LEAST_WIDTH = 150;

/** The divisions into columns by the number of cards; the first of three cards is as high as the other two. */
const COLUMNS = [[1], [1, 2], [1, 2, 3], [1, 2, 4]] as const;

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
  const isLarge = first?.entries === null && first.dot === null && !first.prose && !isRing(first);
  if (first && isLarge && !isRoomy(first, width)) return false;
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
    growthWish,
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
