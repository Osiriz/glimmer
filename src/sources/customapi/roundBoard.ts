/**
 * Places the one section of the Custom API source that a round display shows: as large as the circle allows. The plan is
 * the one of the normal board (board.ts); this file only chooses the rectangle it gets and where it stands. Without zod,
 * because the card page bundles this file.
 */

import { planBoard } from "./board";
import { CARD_PAD_Y, lossOf } from "./boardCard";
import type { CardPlan } from "./boardCard";
import { BLOCK_GAP, CHAR, SECTION_GAP, stacked, sum } from "./boardPlan";
import type { BlockPlan, SectionPlan } from "./boardPlan";
import type { CardView, EntriesView, FieldView, Visual } from "./view";

/** The section on a round display of 480 pixels. */
export interface RoundBoard {
  readonly plan: CardPlan;
  /** The size of the card in layout pixels, its padding included. */
  readonly width: number;
  readonly height: number;
  /** Pixels of the display per layout pixel. */
  readonly zoom: number;
  /** Where the card stands, in pixels of the display. */
  readonly left: number;
  readonly top: number;
}

/** A place that is compared with the others. */
interface Candidate {
  readonly board: RoundBoard;
  readonly loss: number;
  /** The size of the smallest value, as a zoom. */
  readonly text: number;
}

/** The middle of the display, and how far from it the content may go. */
const MIDDLE = 240;
const RADIUS = 226;

/** How much larger than on the 3.5" display everything is: never smaller on a display of 2.1", and at most. */
export const ROUND_LEAST_ZOOM = 1.39;
export const ROUND_MOST_ZOOM = 3;
/** What the shapes are divided for: a little more, because the title can push a section below the least. */
const PLAN_ZOOM = 1.46;

/** The shapes that are tried: the angle from the middle to a corner, low and wide first. */
const ANGLES = [25, 28, 31, 34, 37, 40, 43, 46, 49, 52, 55, 58] as const;

/** The padding and the border of `.panel` in card.css, left and right together. */
const PAD_X = 26;
const TITLE_HEIGHT = 18;
const TITLE_CHAR = 8.2;
/** What the name below a ring takes, and the largest ring of card.css. */
const RING_LABEL = 18;
const RING_MAX = 180;
/** A graph beside rings gives them what it has above this height. */
const GRAPH_LEAST = 56;
const FIGURE_SIZE = 26;
const ALONE_LABEL = 17;

/** The text in a ring of 100: its size, and the width it has to fit in (as in card.ts). */
const RING_TEXT = { size: 28, width: 68, character: 0.62 } as const;
/** The size of the names and values of a section. */
const TEXT_SIZE = 12;
/** A name of a column or a text that is cut is a loss, but a smaller one than an entry without room. */
const CUT_LOSS = 0.5;

/** A part of the content: half its width, and from where to where it goes. */
interface Extent {
  readonly half: number;
  readonly top: number;
  readonly bottom: number;
}

// A block of a plan names only fields of the card it was planned for, and of the kind it shows.
const fieldOf = (card: CardView, index: number): FieldView => card.fields[index] as FieldView;
const rowsOf = (card: CardView, index: number): EntriesView["rows"] =>
  (fieldOf(card, index).entries as EntriesView).rows;

const heightOf = ({ blocks }: SectionPlan): number =>
  stacked(
    blocks.map(({ height }) => height),
    BLOCK_GAP,
  );

const isGraph = ({ type }: BlockPlan): boolean => type === "plot" || type === "chart" || type === "history";

/**
 * Give rings the height that graphs in the same section can spare: they are hard to read when they are small.
 * @param plan the plan of the section
 * @returns the plan, as high as before
 */
function withLargerRings(plan: CardPlan): CardPlan {
  const blocks = plan.columns.flat().flatMap((section) => section.blocks);
  const spare = sum(blocks.filter(isGraph).map(({ height }) => Math.max(0, height - GRAPH_LEAST)));
  const wanted = sum(
    blocks.map((block) => (block.type === "rings" ? Math.max(0, block.most - block.height) : 0)),
  );
  const moved = Math.min(spare, wanted);
  if (moved === 0) return plan;
  const resized = (block: BlockPlan): BlockPlan => {
    if (block.type === "rings") {
      const share = Math.max(0, block.most - block.height) / wanted;
      return { ...block, height: block.height + moved * share };
    }
    if (!isGraph(block)) return block;
    return { ...block, height: block.height - (moved * Math.max(0, block.height - GRAPH_LEAST)) / spare };
  };
  return {
    ...plan,
    columns: plan.columns.map((sections) => sections.map((each) => ({ blocks: each.blocks.map(resized) }))),
  };
}

const ringSize = (block: Extract<BlockPlan, { type: "rings" }>, width: number): number =>
  Math.min(width / block.fields.length, block.height - RING_LABEL, RING_MAX);

/**
 * How small the text in the rings is beside that of the other values.
 * @param plan the plan
 * @param card the section
 * @param width the width inside of the padding
 * @returns 1 when it is at least as large
 */
function ringShare(plan: CardPlan, card: CardView, width: number): number {
  const shares = plan.columns.flat().flatMap(({ blocks }) =>
    blocks.flatMap((block) => {
      if (block.type !== "rings") return [];
      return block.fields.map((field) => {
        const { lines } = fieldOf(card, field).visual as Extract<Visual, { form: "ring" }>;
        const characters = lines[0]?.length ?? 1;
        const size = Math.min(RING_TEXT.size, RING_TEXT.width / (characters * RING_TEXT.character));
        return (size * ringSize(block, width)) / 100 / TEXT_SIZE;
      });
    }),
  );
  return Math.min(1, ...shares);
}

/**
 * Whether a longer text or the names below the columns of a chart are cut.
 * @param plan the plan
 * @param card the section
 * @param width the width inside of the padding
 * @returns true when one of them is
 */
function hasCutText(plan: CardPlan, card: CardView, width: number): boolean {
  return plan.columns.flat().some(({ blocks }) =>
    blocks.some((block) => {
      if (block.type === "prose") {
        const { length } = fieldOf(card, block.field).text;
        return length * CHAR.prose > block.lines * width;
      }
      if (block.type !== "chart" || block.every > 1) return false;
      const names = rowsOf(card, block.field).slice(0, block.shown);
      return names.some(({ name }) => name.length * CHAR.label > width / block.shown);
    }),
  );
}

/**
 * How far a block goes.
 * @param block the block
 * @param card the section
 * @param width the width inside of the padding
 * @param top where it begins
 * @returns its parts
 */
function extentsOf(block: BlockPlan, card: CardView, width: number, top: number): Extent[] {
  const bottom = top + block.height;
  if (block.type === "figure" && block.alone) {
    const { text: value, dot, label } = fieldOf(card, block.field);
    const characters = value.length + (dot === null ? 0 : 1);
    const text = Math.max((characters * CHAR.large * block.size) / FIGURE_SIZE, label.length * CHAR.label);
    const height = block.size * 1.1 + (label === "" ? 0 : ALONE_LABEL);
    const start = top + (block.height - height) / 2;
    return [{ half: Math.min(width, text) / 2, top: start, bottom: start + height }];
  }
  if (block.type === "rings") {
    const cell = width / block.fields.length;
    const size = ringSize(block, width);
    const middle = width / 2 - cell / 2;
    const start = top + (block.height - size - RING_LABEL) / 2;
    // A ring has no corners: a few slices of it.
    const slices = [0, 0.15, 0.5, 0.85, 1].map((at): Extent => {
      const y = start + at * size;
      return { half: middle + size * Math.sqrt(at * (1 - at)), top: y, bottom: y };
    });
    const names = block.fields.map((field) => fieldOf(card, field).label.length * CHAR.label);
    const name = Math.min(cell, Math.max(0, ...names)) / 2;
    return [...slices, { half: middle + name, top: start + size, bottom: start + size + RING_LABEL }];
  }
  return [{ half: width / 2, top, bottom }];
}

/**
 * How far the content of a section goes.
 * @param plan the plan
 * @param card the section
 * @param width the width inside of the padding
 * @returns the parts from the title down, counted from the upper edge of the card
 */
function contentOf(plan: CardPlan, card: CardView, width: number): Extent[] {
  const extents: Extent[] = [];
  let top = CARD_PAD_Y / 2;
  if (card.title !== "" || plan.more > 0) {
    const more = plan.more > 0 ? 4 : 0;
    const text = Math.min(width, (card.title.length + more) * TITLE_CHAR);
    extents.push({ half: text / 2, top, bottom: top + TITLE_HEIGHT });
    top += TITLE_HEIGHT + SECTION_GAP;
  }
  // The rooms in a circle are too narrow for two columns of sections: all of them stand below each other.
  for (const each of plan.columns.flat()) {
    let at = top;
    for (const block of each.blocks) {
      extents.push(...extentsOf(block, card, width, at));
      at += block.height + BLOCK_GAP;
    }
    top += heightOf(each) + plan.gap;
  }
  return extents;
}

/**
 * The height from which the farthest corner is nearest.
 * @param extents the content
 * @returns that height, and how far the corner is
 */
function middleOf(extents: readonly Extent[]): { readonly at: number; readonly far: number } {
  const from = Math.min(...extents.map(({ top }) => top));
  const to = Math.max(...extents.map(({ bottom }) => bottom));
  let best = { at: from, far: Infinity };
  for (let at = from; at <= to; at += 1) {
    const far = Math.max(
      ...extents.map(({ half, top, bottom }) => Math.hypot(half, Math.max(at - top, bottom - at))),
    );
    if (far < best.far) best = { at, far };
  }
  return best;
}

/**
 * Place a section in one of the shapes.
 * @param card the section
 * @param angle the angle from the middle to a corner, in degrees
 * @returns where it stands
 */
function placeIn(card: CardView, angle: number): Candidate {
  const turn = (angle * Math.PI) / 180;
  const radius = RADIUS / PLAN_ZOOM;
  // The title goes into the curve above the rectangle.
  const title = card.title === "" ? 0 : TITLE_HEIGHT + SECTION_GAP;
  const room = {
    width: 2 * radius * Math.cos(turn) + PAD_X,
    height: 2 * radius * Math.sin(turn) + CARD_PAD_Y + title,
  };
  const { scale, cards, rows } = planBoard([{ ...card, wide: false }], room, false);
  const plan = withLargerRings(cards[0] as CardPlan);
  const width = room.width / scale;
  const { at, far } = middleOf(contentOf(plan, card, width - PAD_X));
  const zoom = Math.min(ROUND_MOST_ZOOM, RADIUS / far);
  const [left, top] = [MIDDLE - (width / 2) * zoom, MIDDLE - at * zoom];
  return {
    board: { plan, width, height: sum(rows), zoom, left, top },
    loss: lossOf(plan) + (hasCutText(plan, card, width - PAD_X) ? CUT_LOSS : 0),
    text: zoom * ringShare(plan, card, width - PAD_X),
  };
}

const isReadable = ({ board }: Candidate): boolean => board.zoom >= ROUND_LEAST_ZOOM - 0.02;

/**
 * Whether a shape is better than another: readable before unreadable (the title can push a wide one below the least
 * size), then what is left out, then the size of the text.
 * @param each the shape
 * @param best the best one so far
 * @returns true when it takes its place
 */
function isBetter(each: Candidate, best: Candidate): boolean {
  const readable = Number(isReadable(each)) - Number(isReadable(best));
  return (readable || best.loss - each.loss || each.text - best.text) > 0;
}

/**
 * Place a section in the circle: in the shape that leaves out the least, of these in the one with the largest text.
 * @param card the section
 * @returns where it stands
 */
export function planRound(card: CardView): RoundBoard {
  const all = ANGLES.map((angle) => placeIn(card, angle));
  return all.reduce((best, each) => (isBetter(each, best) ? each : best)).board;
}
