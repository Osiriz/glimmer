/** What the cards would show now: the current value of every field, and whether everything fits on the display. */

import type { DataValue } from "../answer";
import { boardOf, planBoard } from "../board";
import type { CardPlan } from "../board";
import { buildBody, recordGraphs } from "../body";
import { CustomapiHistory } from "../history";
import { pageView } from "../view";
import type { FieldView } from "../view";
import type { CardDraft, Draft } from "./draft";

/** A card of the draft as it would be shown. */
export interface CardPreview {
  /** The fields or the rows, in order. */
  readonly fields: readonly FieldView[];
  /** How many of them have no place on the display. */
  readonly hidden: number;
}

/** The size of the display in pixels. */
export interface DisplaySize {
  readonly width: number;
  readonly height: number;
}

/**
 * Whether a card has something to show.
 * @param card the card
 * @returns false for a card without fields
 */
function isFilled(card: CardDraft): boolean {
  return card.type === "list" || card.fields.length > 0;
}

/**
 * Work out what the display would show. The same functions as on the display do it, so both say the same.
 * @param draft the draft
 * @param data the sample
 * @param size the size of the display
 * @param now the present
 * @returns one entry per card of the draft
 */
export function previewOf(
  draft: Draft,
  data: DataValue,
  size: DisplaySize,
  now: number,
): readonly CardPreview[] {
  const cards = draft.cards
    .filter(isFilled)
    .map((card) => (card.type === "values" ? { ...card, fields: [...card.fields] } : card));
  if (cards.length === 0) return draft.cards.map(() => ({ fields: [], hidden: 0 }));
  const setup = { title: draft.title, intervalS: draft.intervalS, cards };
  const history = new CustomapiHistory(draft.intervalS * 1000);
  recordGraphs(history, setup, data, now);
  const { cards: views } = pageView(buildBody(setup, data, history, now, false), now);
  const { room, landscape } = boardOf(size.width, size.height);
  const plan = planBoard(views, room, landscape);
  const shown = views.map((view, index) => ({
    fields: view.type === "list" ? view.rows : view.fields,
    hidden: (plan.cards[index] as CardPlan).hidden,
  }));
  const next = shown.values();
  return draft.cards.map(
    (card) => (isFilled(card) ? next.next().value : undefined) ?? { fields: [], hidden: 0 },
  );
}
