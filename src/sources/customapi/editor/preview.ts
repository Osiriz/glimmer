/** What the cards would show now: the current value of every field, and whether everything fits on the display. */

import type { DataValue } from "../answer";
import { boardOf, planBoard } from "../board";
import { canBeLarge, isShownLarge } from "../boardCard";
import type { CardPlan } from "../boardCard";
import type { BlockPlan } from "../boardPlan";
import { buildBody, recordGraphs } from "../body";
import { CustomapiHistory } from "../history";
import type { MatchRunner } from "../pattern";
import { pageView } from "../view";
import type { FieldView } from "../view";
import { filledCards, isFilled } from "./draft";
import type { Draft } from "./draft";

/** A card of the draft as it would be shown. */
export interface CardPreview {
  /** The values and the lists, in order. */
  readonly fields: readonly FieldView[];
  /** What a list has no place for, in the order of the fields; null when nothing is missing. */
  readonly missing: readonly (Missing | null)[];
  /** How many values, entries and attributes have no place on the display. */
  readonly hidden: number;
  /** The wishes that were withdrawn, because the display has no room for them. */
  readonly refused: Refused;
}

/** The wishes that were withdrawn. */
export interface Refused {
  /** The number of columns, the same for all cards. */
  readonly columns: boolean;
  /** The whole width for this card. */
  readonly wide: boolean;
  /** The large values, in the order of the fields. */
  readonly large: readonly boolean[];
}

/** What a list has no place for. */
export interface Missing {
  readonly entries: number;
  /** The names of the attributes. */
  readonly columns: readonly string[];
}

const NOTHING: CardPreview = {
  fields: [],
  missing: [],
  hidden: 0,
  refused: { columns: false, wide: false, large: [] },
};

/**
 * What a list has no place for.
 * @param view the field
 * @param blocks the parts of its card
 * @param field its place on the card
 * @returns the entries and the attributes, null when nothing is missing or the whole field is
 */
function missingOf(view: FieldView, blocks: readonly BlockPlan[], field: number): Missing | null {
  const { entries: list } = view;
  const block = blocks.find((each) => "shown" in each && each.field === field);
  // A list that shows nothing at all says why.
  if (list === null || list.note !== "" || block === undefined || !("shown" in block)) return null;
  const entries = list.total - block.shown;
  // Columns only ever show one attribute; the options of the list say so.
  const columns =
    block.type === "chart"
      ? []
      : list.labels.slice(block.type === "table" ? block.widths.length : block.cells);
  return entries > 0 || columns.length > 0 ? { entries, columns } : null;
}

/** The size of the display in pixels. */
export interface DisplaySize {
  readonly width: number;
  readonly height: number;
}

/**
 * Work out what the display would show. The same functions as on the display do it, so both say the same.
 * @param draft the draft
 * @param data the sample
 * @param size the size of the display
 * @param now the present
 * @param match runs the expressions
 * @returns one entry per card of the draft
 */
export function previewOf(
  draft: Draft,
  data: DataValue,
  size: DisplaySize,
  now: number,
  match: MatchRunner,
): readonly CardPreview[] {
  const cards = filledCards(draft);
  if (cards.length === 0) return draft.cards.map(() => NOTHING);
  const setup = { ...draft, cards };
  const history = new CustomapiHistory(draft.intervalS * 1000);
  recordGraphs(history, setup, data, now, match);
  const { cards: views, columns } = pageView(buildBody(setup, data, history, now, false, match), now);
  const { room, landscape } = boardOf(size.width, size.height);
  const plan = planBoard(views, room, landscape, columns);
  const isOther = views.length > 1 && columns !== undefined && plan.columns !== columns;
  const shown = views.map(({ fields, wide }, index): CardPreview => {
    const content = plan.cards[index] as CardPlan;
    const { hidden, columnSpan } = content;
    const blocks = content.columns.flat().flatMap((section) => section.blocks);
    const missing = fields.map((view, field) => missingOf(view, blocks, field));
    const attributes = missing.reduce((total, each) => total + (each?.columns.length ?? 0), 0);
    const large = fields.map(
      (view, field) => view.size === "large" && canBeLarge(view) && !isShownLarge(content, field),
    );
    const refused = { columns: isOther, wide: wide === true && columnSpan < plan.columns, large };
    return { fields, missing, hidden: hidden + attributes, refused };
  });
  const next = shown.values();
  return draft.cards.map((card) => (isFilled(card) ? next.next().value : undefined) ?? NOTHING);
}
