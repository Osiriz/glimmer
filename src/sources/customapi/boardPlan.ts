/**
 * What the plan of the Custom API page is made of: the parts of a card, the sections they form, and the sizes the single
 * values (boardCard.ts) and the lists (boardLists.ts) have in common. Without zod, because the card page bundles this file.
 */

import type { Visual } from "./view";

/** A small box with a value; `span` is how many columns it covers. */
export interface TilePlan {
  readonly field: number;
  readonly span: number;
}

/**
 * A part of a card, over its whole width.
 * - `figure`: a large value with its name beside it, or below it when it has the card for itself
 * - `line`: a name and a value in one line
 * - `bar`, `plot`, `history`, `states`: what is drawn for the value above
 * - `rings`: rings side by side, each with its name below it
 * - `prose`: a name and below it a longer text
 * - `tiles`: small boxes side by side
 * - `heading`: the name of a list, and how many of its entries have no room
 * - `table`: the entries of a list, one per row with its attributes in columns
 * - `boxes`: the entries of a list as boxes
 * - `chart`: the entries of a list as columns side by side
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
  | { readonly type: "bar" | "plot" | "history" | "states"; readonly field: number; readonly height: number }
  | {
      readonly type: "rings";
      readonly fields: readonly number[];
      readonly height: number;
      /** The height at which they are as wide as there is room for. */
      readonly most: number;
    }
  | { readonly type: "prose"; readonly field: number; readonly height: number; readonly lines: number }
  | {
      readonly type: "tiles";
      readonly height: number;
      readonly columns: number;
      readonly tiles: readonly TilePlan[];
    }
  | {
      readonly type: "heading";
      readonly field: number;
      readonly height: number;
      /** The entries without room. */
      readonly more: number;
    }
  | {
      readonly type: "table";
      readonly field: number;
      readonly height: number;
      /** How often the table stands side by side. */
      readonly columns: number;
      /** The rows of one of them and the height of each. */
      readonly perColumn: number;
      readonly rowHeight: number;
      /** Whether the attributes are named above them. */
      readonly head: boolean;
      /** The widths of the attributes that are shown; the name of the entry gets the rest. */
      readonly widths: readonly number[];
      /** The width of one of them: a table without bars is only as wide as its own entries need. */
      readonly width: number;
      /** How many attributes have no room. */
      readonly cut: number;
      /** Whether the names are wide enough to say so in words. */
      readonly hasNote: boolean;
      /** The entries that are shown. */
      readonly shown: number;
    }
  | {
      readonly type: "boxes";
      readonly field: number;
      readonly height: number;
      readonly columns: number;
      readonly boxHeight: number;
      /** The attributes and the entries that are shown. */
      readonly cells: number;
      /** How many have no room. */
      readonly cut: number;
      readonly shown: number;
    }
  | {
      readonly type: "chart";
      readonly field: number;
      readonly height: number;
      /** The entries that are shown. */
      readonly shown: number;
      /** Whether their numbers stand above them; else there is an axis. */
      readonly hasValues: boolean;
      /** Every how many columns there is room for a name. */
      readonly every: number;
    };

/** A value with all that belongs to it; the parts stand closer together than the sections. */
export interface SectionPlan {
  readonly blocks: readonly BlockPlan[];
}

/** Between two columns of sections, and between two tables side by side. */
export const COLUMN_GAP = 18;

/** Between two sections (it grows up to SECTION_GAP_MAX of boardCard.ts when there is room) and inside of one. */
export const SECTION_GAP = 6;
export const BLOCK_GAP = 3;
export const LINE_HEIGHT = 18;
export const TILE_GAP = 6;

/** The width of a character at the sizes of card.css, on the safe side. */
export const CHAR = {
  large: 15.4,
  medium: 11,
  label: 6.6,
  prose: 7.2,
  head: 6.6,
  tile: 7.9,
  tileLabel: 7,
} as const;

/**
 * How large a card is drawn: as it should be, with low graphs, or with the first value no larger than the others;
 * `all` is only used to measure how much height a card could use.
 */
export type Fit = "all" | "wanted" | "least" | "compact";

/** The room a form of {@link Visual} takes below its value. */
interface VisualLayout {
  /** The least height, by how large the card is drawn. */
  readonly height: Readonly<Record<Fit, number>>;
  /** Whether it takes the height that is left. */
  readonly grows: boolean;
}

const BAR_HEIGHT = 9;
const STATES_HEIGHT = 16;
/** The height a form that grows should have. */
export const GROWN_HEIGHT = 64;

/** Every form with its room. The sizes of a new one belong here, not into the modules that place it. */
export const VISUALS: Readonly<Record<Visual["form"], VisualLayout>> = {
  bar: {
    height: { all: BAR_HEIGHT, wanted: BAR_HEIGHT, least: BAR_HEIGHT, compact: BAR_HEIGHT },
    grows: false,
  },
  ring: { height: { all: 90, wanted: 90, least: 72, compact: 50 }, grows: true },
  plot: { height: { all: GROWN_HEIGHT, wanted: GROWN_HEIGHT, least: 40, compact: 28 }, grows: true },
  history: { height: { all: GROWN_HEIGHT, wanted: GROWN_HEIGHT, least: 40, compact: 28 }, grows: true },
  states: {
    height: { all: STATES_HEIGHT, wanted: STATES_HEIGHT, least: STATES_HEIGHT, compact: STATES_HEIGHT },
    grows: false,
  },
};

/** The same for any part of a card: most of them are no form. */
const LAYOUTS: Readonly<Partial<Record<BlockPlan["type"], VisualLayout>>> = {
  ...VISUALS,
  rings: VISUALS.ring,
  chart: VISUALS.plot,
};

/** A section that is being planned. */
export interface Section {
  readonly blocks: BlockPlan[];
  readonly height: number;
  /** The values in it. */
  readonly fields: number;
}

/**
 * Add up numbers.
 * @param values the numbers
 * @returns their sum, 0 for none
 */
export const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/**
 * The height of things below each other.
 * @param heights their heights
 * @param gap the space between two of them
 * @returns the height of all
 */
export const stacked = (heights: readonly number[], gap: number): number =>
  sum(heights) + gap * Math.max(0, heights.length - 1);

/**
 * How many things stand side by side.
 * @param width the width for them
 * @param least the least width of one
 * @param gap the space between two of them
 * @returns the number, 0 when not even one has room
 */
export const columnsIn = (width: number, least: number, gap: number): number =>
  Math.floor((width + gap) / (least + gap));

/**
 * A section of its blocks.
 * @param blocks the blocks
 * @param fields the values in it
 * @returns the section
 */
export function section(blocks: BlockPlan[], fields = 1): Section {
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
 * Whether a part of a card takes the height that is left, as a graph does.
 * @param block the part
 * @returns true when it does
 */
export const isGrowing = (block: BlockPlan): boolean => LAYOUTS[block.type]?.grows === true;

/**
 * Whether anything in a section takes the height that is left.
 * @param part the section
 * @returns true when something does
 */
export const hasGrowing = (part: SectionPlan): boolean => part.blocks.some(isGrowing);

/**
 * The height of sections below each other.
 * @param sections the sections
 * @returns the height
 */
export const stackedSections = (sections: readonly Section[]): number =>
  stacked(
    sections.map(({ height }) => height),
    SECTION_GAP,
  );
