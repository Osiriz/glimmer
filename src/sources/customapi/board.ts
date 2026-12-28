/**
 * Divides the display between the cards of the Custom API source and places their values. A pure function, so the page
 * that draws the cards and the form that says whether everything fits come to the same result. Without zod, because the
 * card page bundles this file.
 *
 * What is wanted: everything visible, as large as possible. So the largest text size is taken with which all cards fit
 * in one of the possible divisions into columns. When even the smallest does not hold them all, the last values of a
 * card are left out and counted, never cut.
 *
 * What the user wishes (large or small values, cards over the whole width, a number of columns) counts as long as nothing gets
 * lost by it; otherwise the wish is withdrawn, and the editor says so.
 *
 * What is in a card is placed in boardCard.ts, its lists in boardLists.ts; what they have in common is in boardPlan.ts.
 *
 * All sizes are layout pixels of the 3.5" display at text size 1; the page enlarges them by {@link BoardPlan.scale}.
 * The heights are those of card.css: change both (card/markup.test.ts compares them).
 */

import { displayScale } from "../../shared/display/displayScale";
import {
  areWishesMet,
  CARD_PAD_Y,
  cardHeight,
  figureWish,
  firstHeight,
  isLarge,
  isRoomy,
  isSmall,
  keepsColumns,
  lossOf,
  placeCard,
  growthWish,
  stretchWish,
  tilesInRow,
  wishesSize,
  wishOf,
  worthOf,
} from "./boardCard";
import type { CardBox, CardPlan, Place } from "./boardCard";
import { hasRoomForCells, keepsCells, ROW_MIN_WIDTH } from "./boardLists";
import { stacked, sum } from "./boardPlan";
import type { Fit } from "./boardPlan";
import type { CardView, FieldView } from "./view";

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

/**
 * How many cards stand together: those between two cards over the whole width.
 * @param cards the cards
 * @returns the numbers, 1 for a card over the whole width
 */
function groupsOf(cards: readonly CardView[]): number[] {
  const groups: number[] = [];
  cards.forEach(({ wide }, index) => {
    const isNew = index === 0 || wide === true || cards[index - 1]?.wide === true;
    if (isNew) groups.push(1);
    else groups[groups.length - 1] = (groups.at(-1) as number) + 1;
  });
  return groups;
}

/**
 * Where the cards of a group stand: down the first column, then the next one. Of three cards in two columns the first
 * is as high as the other two together, and a single card has the whole width.
 * @param count the number of cards
 * @param columns the number of columns
 * @param top the first row
 * @returns the places, null when the cards do not fill the columns
 */
function placesOf(count: number, columns: number, top: number): readonly Place[] | null {
  if (count === 1) return [{ column: 0, row: top, rowSpan: 1, columnSpan: columns }];
  if (count === 3 && columns === 2) {
    return [
      { column: 0, row: top, rowSpan: 2, columnSpan: 1 },
      { column: 1, row: top, rowSpan: 1, columnSpan: 1 },
      { column: 1, row: top + 1, rowSpan: 1, columnSpan: 1 },
    ];
  }
  const rows = count / columns;
  if (!Number.isInteger(rows)) return null;
  return Array.from({ length: count }, (_value, index) => ({
    column: Math.floor(index / rows),
    row: top + (index % rows),
    rowSpan: 1,
    columnSpan: 1,
  }));
}

/** A division of the display: where each card stands. */
interface Division {
  readonly columns: number;
  readonly places: readonly Place[];
}

/**
 * The possible divisions, the one with the fewest columns first.
 * @param cards the cards
 * @returns the divisions
 */
function divisionsOf(cards: readonly CardView[]): Division[] {
  const groups = groupsOf(cards);
  return Array.from({ length: Math.max(1, ...groups) }, (_value, index) => index + 1).flatMap((columns) => {
    const places: Place[] = [];
    for (const count of groups) {
      const top = Math.max(0, ...places.map(({ row, rowSpan }) => row + rowSpan));
      const own = placesOf(count, columns, top);
      if (own === null) return [];
      places.push(...own);
    }
    return [{ columns, places }];
  });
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
 * with room for its names or with all of its columns.
 * @param box the card
 * @param demand how much room it should have
 * @param usual its width in the smallest text size
 * @returns true when nothing is squeezed
 */
function isWideEnough(box: CardBox, demand: Width, usual: number): boolean {
  const { card, width } = box;
  if (demand === "any") return true;
  if (!keepsColumns(card, width, usual)) return false;
  if (demand === "kept") return keepsCells(card, width, usual);
  if (!hasRoomForCells(card, width)) return false;
  if (demand === "cells") return true;
  const hasList = card.fields.some(({ entries }) => entries !== null);
  if (hasList && width < (demand === "roomy" ? ROW_MIN_WIDTH : ROW_LEAST_WIDTH)) return false;
  const isSqueezed = (view: FieldView, index: number): boolean =>
    isLarge(view, index) && (!view.prose || view.size === "large") && !isRoomy(view, width);
  if (card.fields.some(isSqueezed)) return false;
  const tiles = card.fields.filter(
    (view, index) => !isLarge(view, index) && (view.dot !== null || isSmall(view)),
  ).length;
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
 * The width inside a card.
 * @param room the room
 * @param columns the number of columns
 * @param span how many of them the card covers
 * @returns the width
 */
const widthIn = (room: Room, columns: number, span = 1): number =>
  ((room.width + CARD_GAP) * span) / columns - CARD_GAP - CARD_PAD_X;

/**
 * Whether a card is wide enough at all.
 * @param room the room
 * @param columns the number of columns
 * @returns true when it is; a single column always is
 */
const hasRoomForColumns = (room: Room, columns: number): boolean =>
  columns === 1 || widthIn(room, columns) >= CARD_MIN_WIDTH;

/**
 * Try a division.
 * @param cards the cards
 * @param room the room, at the text size that is tried
 * @param division where the cards stand
 * @param fit how large the cards are drawn
 * @param demand how wide the cards have to be
 * @param usualRoom the room at the smallest text size
 * @returns the division, null when the columns are too narrow
 */
function attempt(
  cards: readonly CardView[],
  room: Room,
  division: Division,
  fit: Fit,
  demand: Width,
  usualRoom = room,
): Attempt | null {
  const { columns, places } = division;
  if (!hasRoomForColumns(room, columns)) return null;
  const boxes = cards.map((card, index) => {
    const place = places[index] as Place;
    return { card, width: widthIn(room, columns, place.columnSpan), ...place };
  });
  if (!boxes.every((box) => isWideEnough(box, demand, widthIn(usualRoom, columns, box.columnSpan))))
    return null;
  const needs = Array.from(
    { length: Math.max(0, ...boxes.map(({ row, rowSpan }) => row + rowSpan)) },
    (_value, row) => Math.max(0, ...boxesOfRow(boxes, row).map((box) => cardHeight(box, fit))),
  );
  // Last, when the rows it covers are known.
  for (const box of boxes.filter(({ rowSpan }) => rowSpan > 1)) {
    const { row: top, rowSpan } = box;
    const missing = cardHeight(box, fit) - stacked(needs.slice(top, top + rowSpan), CARD_GAP);
    if (missing <= 0) continue;
    for (let row = top; row < top + rowSpan; row += 1)
      needs[row] = (needs[row] as number) + missing / rowSpan;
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
function leastLoss<T extends { readonly loss: number }>(plans: readonly T[]): T {
  const least = Math.min(...plans.map(({ loss }) => loss));
  return plans.find(({ loss }) => loss === least) as T;
}

/** The cards with those wishes that are tried. */
interface Wanted {
  readonly cards: readonly CardView[];
  readonly columns?: number | undefined;
}

/** Adds one wish. */
type Wish = (wanted: Wanted) => Wanted;

/**
 * A wish for one card.
 * @param index the card
 * @param change adds it to the card
 * @returns the wish
 */
const onCard =
  (index: number, change: (card: CardView) => CardView): Wish =>
  (wanted) => ({ ...wanted, cards: wanted.cards.map((card, at) => (at === index ? change(card) : card)) });

/**
 * A value whose size the layout decides.
 * @param view the value
 * @returns the value without its wish
 */
const withoutSize = (view: FieldView): FieldView => ({ ...view, size: undefined });

/**
 * The wishes that may be withdrawn, those for a whole card first: with them the number of columns may not be possible.
 * @param wanted the cards and the number of columns, undefined for any
 * @returns the wishes
 */
function wishesOf(wanted: Wanted): Wish[] {
  const { cards, columns } = wanted;
  return [
    ...cards.flatMap(({ wide }, index) =>
      wide === true ? [onCard(index, (card) => ({ ...card, wide }))] : [],
    ),
    ...(columns === undefined ? [] : [(others: Wanted): Wanted => ({ ...others, columns })]),
    ...cards.flatMap(({ fields }, index) =>
      fields.flatMap((view, field) => {
        if (!wishesSize(view, field)) return [];
        return [onCard(index, (card) => ({ ...card, fields: card.fields.with(field, view) }))];
      }),
    ),
  ];
}

/**
 * The cards without their wishes.
 * @param cards the cards
 * @returns the cards
 */
const withoutWishes = (cards: readonly CardView[]): CardView[] =>
  cards.map((card) => ({
    ...card,
    wide: false,
    fields: card.fields.map((view) => (view.size === undefined ? view : withoutSize(view))),
  }));

/**
 * Divide the page below the header. A wish that would cost a value is withdrawn: the first ones that go together stay.
 * @param cards the cards
 * @param room the room
 * @param landscape whether cards rather stand side by side
 * @param columns in how many columns the cards should stand, undefined for any
 * @returns the plan
 */
export function planBoard(
  cards: readonly CardView[],
  room: Room,
  landscape: boolean,
  columns?: number,
): BoardPlan {
  const planOf = (wanted: Wanted): BoardPlan => {
    const plan = divide(wanted, room, landscape);
    if (stacked(plan.rows, CARD_GAP) <= room.height) return plan;
    // Too high even with one value each: the lists of the cards with a title give up the lines with their names.
    return divide({ ...wanted, cards: wanted.cards.map(withoutListNames) }, room, landscape);
  };
  const plain: Wanted = { cards: withoutWishes(cards) };
  const usual = planOf(plain);
  const wishes = wishesOf({ cards, columns });
  if (wishes.length === 0) return usual;
  const tooHigh = ({ rows, scale }: BoardPlan): number =>
    Math.max(0, stacked(rows, CARD_GAP) - room.height / scale);
  const tried = (wanted: Wanted): BoardPlan | null => {
    const plan = planOf(wanted);
    const isMet =
      tooHigh(plan) <= tooHigh(usual) &&
      (wanted.columns === undefined || plan.columns === wanted.columns) &&
      wanted.cards.every((card, index) =>
        areWishesMet(card, plan.cards[index] as CardPlan, usual.cards[index] as CardPlan),
      );
    return isMet ? plan : null;
  };
  const all = tried({ cards, columns });
  if (all !== null) return all;
  let best = { wanted: plain, plan: usual };
  for (const wish of wishes) {
    const wanted = wish(best.wanted);
    const plan = tried(wanted);
    if (plan !== null) best = { wanted, plan };
  }
  return best.plan;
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
 * @param wanted the cards and the number of columns; any number when that one is not possible
 * @param room the room
 * @param landscape whether cards rather stand side by side
 * @returns the plan
 */
function divide(wanted: Wanted, room: Room, landscape: boolean): BoardPlan {
  const { cards } = wanted;
  const possible = divisionsOf(cards);
  const wished = possible.filter(
    ({ columns }) => columns === wanted.columns && hasRoomForColumns(room, columns),
  );
  const options = wished.length > 0 ? wished : possible;
  const order = landscape ? options.toReversed() : options;
  const at = (scale: number): Room => ({ width: room.width / scale, height: room.height / scale });
  const finish = (tried: Attempt, scale: number): BoardPlan => {
    const rows = rowHeights(tried, at(scale).height);
    const plans = tried.boxes.map((box) => {
      const { column, row, rowSpan, columnSpan } = box;
      const own = stacked(rows.slice(row, row + rowSpan), CARD_GAP);
      return { column, row, rowSpan, columnSpan, ...placeCard(box, own - CARD_PAD_Y) };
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
      for (const division of order) {
        const tried = attempt(cards, at(scale), division, "wanted", scale > 1 ? demand : "cells", room);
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
    order.flatMap((division) => {
      const tried = attempt(cards, room, division, fit, "any");
      // Without room for all, the heights come out the same however large the cards should be: once is enough.
      const isScarce = tried !== null && stacked(tried.needs, CARD_GAP) > room.height;
      if (tried === null || (isScarce && fit !== "wanted")) return [];
      const each = finish(tried, 1);
      return [{ plan: each, division, loss: planLoss(each) + FIT_LOSS[fit] }];
    }),
  );
  const usable = plans.filter(({ plan }) => stacked(plan.rows, CARD_GAP) <= room.height);
  const { plan: best, division } = leastLoss(usable.length > 0 ? usable : plans);
  // A larger text when that costs nothing more.
  for (const scale of SCALES) {
    const tried = scale > 1 ? attempt(cards, at(scale), division, "wanted", "kept", room) : null;
    if (tried === null || stacked(tried.needs, CARD_GAP) > at(scale).height) continue;
    const larger = finish(tried, scale);
    if (planLoss(larger) <= planLoss(best)) return larger;
  }
  return best;
}
