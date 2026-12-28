/**
 * Places a list of the Custom API source that is drawn as columns side by side, one per entry. Without zod, because the
 * card page bundles this file.
 */

import { CHAR, LINE_HEIGHT, section, VISUALS } from "./boardPlan";
import type { BlockPlan, Fit, Section } from "./boardPlan";
import type { EntriesView } from "./view";

/** The least width of a column with the space to the next one. */
const COLUMN_PITCH = 9;
/** From this width on every column has its name, cut when it is longer. */
const NAMED_PITCH = 26;
/** The most characters of a name that count when only some columns have theirs. */
const NAME_LENGTH = 8;
/** The line with the names of the columns, and the one with their numbers. */
const CHART_LINE = 14;
/** The width of the axis with the space to the columns. */
const AXIS_WIDTH = 40;

/** A list with something to draw. */
type ChartView = EntriesView & { readonly chart: NonNullable<EntriesView["chart"]> };

/** A list with its name and the width for it. */
interface ChartBox {
  readonly field: number;
  readonly label: string;
  readonly list: ChartView;
  readonly width: number;
}

/**
 * Whether a list is drawn as columns; without entries or a number it only says so.
 * @param list the list
 * @returns true when there is something to draw
 */
export const isChart = (list: EntriesView): list is ChartView => list.chart !== null && list.note === "";

/**
 * The length of the longest text.
 * @param texts the texts
 * @returns its characters
 */
const longest = (texts: readonly string[]): number => Math.max(0, ...texts.map((text) => text.length));

/**
 * The section of a list that is drawn as columns.
 * @param box the list
 * @param fit how high the columns are
 * @returns the section
 */
export function chartSection(box: ChartBox, fit: Fit): Section {
  const { field, label, list, width } = box;
  const total = list.rows.length;
  const { cell } = list.chart;
  const value = longest(
    list.rows.flatMap(({ cells }) => cells.slice(cell, cell + 1).map(({ text }) => text)),
  );
  // Numbers above the columns say more than an axis beside them.
  const hasValues = value * CHAR.head + 2 <= width / total;
  const room = hasValues ? width : width - AXIS_WIDTH;
  const shown = Math.max(1, Math.min(total, Math.floor(room / COLUMN_PITCH)));
  const pitch = room / shown;
  const name = Math.min(NAME_LENGTH, longest(list.rows.map((row) => row.name))) * CHAR.head;
  const every = pitch >= NAMED_PITCH ? 1 : Math.max(1, Math.ceil(name / pitch));
  const block: BlockPlan = {
    type: "chart",
    field,
    height: VISUALS.plot.height[fit] + (hasValues ? 2 : 1) * CHART_LINE,
    shown,
    hasValues,
    every,
  };
  const heading: BlockPlan = { type: "heading", field, height: LINE_HEIGHT, more: list.total - shown };
  return section(label === "" ? [block] : [heading, block]);
}
