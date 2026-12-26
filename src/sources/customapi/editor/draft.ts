/** What the user is setting up: like a setup, but a card may still be empty. Every change makes a new draft. */

import { CUSTOMAPI_DEFAULT_INTERVAL_S } from "../intervals";
import { CUSTOMAPI_MAX_CARDS, CUSTOMAPI_MAX_FIELDS, CUSTOMAPI_MAX_STEPS, fitsSettings } from "../model";
import type { CustomapiSetup, Field, ListSetup } from "../model";
import type { DataValue } from "../answer";
import { rowKey } from "./sampleTree";

/** A card with single values, maybe none yet. */
export interface ValuesDraft {
  readonly type: "values";
  readonly title: string;
  readonly fields: readonly Field[];
}
export type CardDraft = ValuesDraft | ListSetup;

/** The whole source. */
export interface Draft {
  readonly title: string;
  readonly intervalS: number;
  readonly cards: readonly CardDraft[];
}

const EMPTY_CARD: ValuesDraft = { type: "values", title: "", fields: [] };

/** What a new source starts with. The name stands on the display, whose texts are English. */
export const NEW_DRAFT: Draft = {
  title: "Custom API",
  intervalS: CUSTOMAPI_DEFAULT_INTERVAL_S,
  cards: [EMPTY_CARD],
};

/**
 * Whether a card has something to show.
 * @param card the card
 * @returns false for a card without fields
 */
export function isFilled(card: CardDraft): boolean {
  return card.type === "list" || card.fields.length > 0;
}

/**
 * Change one card.
 * @param draft the draft
 * @param index the place of the card
 * @param change makes the new card
 * @returns the new draft
 */
export function changeCard(draft: Draft, index: number, change: (card: CardDraft) => CardDraft): Draft {
  return { ...draft, cards: draft.cards.map((card, at) => (at === index ? change(card) : card)) };
}

/**
 * Change the fields of a card with single values; a card with a list stays as it is.
 * @param draft the draft
 * @param index the place of the card
 * @param change makes the new fields
 * @returns the new draft
 */
export function changeFields(
  draft: Draft,
  index: number,
  change: (fields: readonly Field[]) => readonly Field[],
): Draft {
  return changeCard(draft, index, (card) =>
    card.type === "values" ? { ...card, fields: change(card.fields) } : card,
  );
}

/**
 * Whether another card fits.
 * @param draft the draft
 * @returns true when it does
 */
export function hasRoomForCard(draft: Draft): boolean {
  return draft.cards.length < CUSTOMAPI_MAX_CARDS;
}

/**
 * Add an empty card at the end.
 * @param draft the draft
 * @returns the new draft, the same one when there is no room
 */
export function addCard(draft: Draft): Draft {
  return hasRoomForCard(draft) ? { ...draft, cards: [...draft.cards, EMPTY_CARD] } : draft;
}

/**
 * Put a list on a card: on the one that is open while it is empty, else on a new one.
 * @param draft the draft
 * @param index the place of the open card
 * @param list the card for the list
 * @returns the new draft and the place of the card, null when there is no room
 */
export function addList(
  draft: Draft,
  index: number,
  list: ListSetup,
): { readonly draft: Draft; readonly index: number } | null {
  const open = draft.cards[index];
  if (open?.type === "values" && open.fields.length === 0) {
    const title = open.title === "" ? list.title : open.title;
    return { draft: changeCard(draft, index, () => ({ ...list, title })), index };
  }
  if (!hasRoomForCard(draft)) return null;
  return { draft: { ...draft, cards: [...draft.cards, list] }, index: draft.cards.length };
}

/**
 * Remove a card. There is always one left.
 * @param draft the draft
 * @param index the place of the card
 * @returns the new draft
 */
export function removeCard(draft: Draft, index: number): Draft {
  const cards = draft.cards.filter((_, at) => at !== index);
  return { ...draft, cards: cards.length === 0 ? [EMPTY_CARD] : cards };
}

/**
 * Move an entry of a list.
 * @param entries the list
 * @param from where it is
 * @param to where it goes
 * @returns the new list, the same one when one of the places does not exist
 */
export function moved<T>(entries: readonly T[], from: number, to: number): readonly T[] {
  if (from === to || !(from in entries) || !(to in entries)) return entries;
  const others = entries.filter((_, at) => at !== from);
  return [...others.slice(0, to), entries[from] as T, ...others.slice(to)];
}

/** What a click on a value of the sample did. */
export type ToggleResult = { readonly draft: Draft } | { readonly problem: "full" | "list" | "deep" };

/**
 * The rows of the sample that are on a card.
 * @param card the card, undefined when there is none
 * @param data the sample, null without one
 * @returns the keys of the rows
 */
export function usedRows(card: CardDraft | undefined, data: DataValue): ReadonlySet<string> {
  if (card === undefined) return new Set();
  const paths = card.type === "list" ? [card.path] : card.fields.map(({ path }) => path);
  return new Set(paths.map((path) => rowKey(path, data)));
}

/**
 * Put a value on a card, or take it off again.
 * @param draft the draft
 * @param index the place of the open card
 * @param field the field for the value
 * @param data the sample: it tells which paths lead to the same value
 * @returns the new draft, or why the value cannot be on the card
 */
export function toggleField(draft: Draft, index: number, field: Field, data: DataValue): ToggleResult {
  const card = draft.cards[index];
  if (card?.type !== "values") return { problem: "list" };
  const key = rowKey(field.path, data);
  const others = card.fields.filter(({ path }) => rowKey(path, data) !== key);
  if (others.length < card.fields.length) return { draft: changeFields(draft, index, () => others) };
  if (card.fields.length >= CUSTOMAPI_MAX_FIELDS) return { problem: "full" };
  if (field.path.length > CUSTOMAPI_MAX_STEPS) return { problem: "deep" };
  return { draft: changeFields(draft, index, (fields) => [...fields, field]) };
}

/**
 * The setup of a draft, without the empty cards.
 * @param draft the draft
 * @returns the setup, or why it cannot be saved
 */
export function setupOf(
  draft: Draft,
): { readonly setup: CustomapiSetup } | { problem: "empty" | "tooLarge" } {
  const cards = draft.cards.flatMap((card): CustomapiSetup["cards"] => {
    if (card.type === "list") return [card];
    return card.fields.length === 0 ? [] : [{ ...card, fields: [...card.fields] }];
  });
  if (cards.length === 0) return { problem: "empty" };
  const setup = { title: draft.title, intervalS: draft.intervalS, cards };
  return fitsSettings(setup) ? { setup } : { problem: "tooLarge" };
}
