/** What the user is setting up: like a setup, but a card may still be empty. Every change makes a new draft. */

import { CUSTOMAPI_DEFAULT_INTERVAL_S } from "../intervals";
import { CUSTOMAPI_MAX_CARDS, CUSTOMAPI_MAX_FIELDS, CUSTOMAPI_MAX_STEPS } from "../constants";
import { fitsSettings } from "../model";
import type { BoardColumns, Column, CustomapiSetup, Field } from "../model";
import type { DataValue } from "../answer";
import { rowKey } from "./sampleTree";

/** A card, maybe with nothing on it yet. */
export interface CardDraft {
  readonly type: "values";
  readonly title: string;
  readonly wide?: boolean | undefined;
  readonly fields: readonly Field[];
}

/** The whole source. */
export interface Draft {
  readonly title: string;
  readonly intervalS: number;
  readonly columns?: BoardColumns | undefined;
  readonly note?: string | undefined;
  readonly cards: readonly CardDraft[];
}

const EMPTY_CARD: CardDraft = { type: "values", title: "", fields: [] };

/** What a new card starts with; the user gives it its name. */
export const NEW_DRAFT: Draft = {
  title: "",
  intervalS: CUSTOMAPI_DEFAULT_INTERVAL_S,
  cards: [EMPTY_CARD],
};

/**
 * Whether a card has something to show.
 * @param card the card
 * @returns false for a card without fields
 */
export function isFilled(card: CardDraft): boolean {
  return card.fields.length > 0;
}

/**
 * The cards that are saved and shown: those with something on them.
 * @param draft the draft
 * @returns the cards, in order
 */
export function filledCards(draft: Draft): CustomapiSetup["cards"] {
  return draft.cards.filter(isFilled).map((card) => ({ ...card, fields: [...card.fields] }));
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
 * Change the fields of a card.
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
  return changeCard(draft, index, (card) => ({ ...card, fields: change(card.fields) }));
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

/**
 * The expressions of a draft.
 * @param draft the draft
 * @returns the expressions, each once
 */
export function draftPatterns(draft: Draft): string[] {
  const displays = draft.cards.flatMap(({ fields }) =>
    fields.flatMap(({ display }) =>
      display.kind === "entries"
        ? [display.name.display, ...display.columns.map((column) => column.display)]
        : [display],
    ),
  );
  const patterns = displays.flatMap((display) => ("pattern" in display ? (display.pattern ?? []) : []));
  return [...new Set(patterns)];
}

/** What a click on a value of the sample did. */
export type ToggleResult = { readonly draft: Draft } | { readonly problem: "full" | "deep" };

/**
 * The rows of the sample that are on a card.
 * @param card the card, undefined when there is none
 * @param data the sample, null without one
 * @returns the keys of the rows
 */
export function usedRows(card: CardDraft | undefined, data: DataValue): ReadonlySet<string> {
  if (card === undefined) return new Set();
  return new Set(card.fields.map(({ path }) => rowKey(path, data)));
}

/**
 * Put a value on a card, or take it off again (a list may be on it more than once).
 * @param draft the draft
 * @param index the place of the open card
 * @param field the field for the value
 * @param data the sample: it tells which paths lead to the same value
 * @returns the new draft, or why the value cannot be on the card
 */
export function toggleField(draft: Draft, index: number, field: Field, data: DataValue): ToggleResult {
  const now = draft.cards[index]?.fields ?? [];
  const key = rowKey(field.path, data);
  const others = now.filter(({ path }) => rowKey(path, data) !== key);
  if (others.length < now.length) return { draft: changeFields(draft, index, () => others) };
  if (now.length >= CUSTOMAPI_MAX_FIELDS) return { problem: "full" };
  if (field.path.length > CUSTOMAPI_MAX_STEPS) return { problem: "deep" };
  return { draft: changeFields(draft, index, (fields) => [...fields, field]) };
}

/**
 * Put a field on a card once more, to show the same list in another way.
 * @param draft the draft
 * @param index the place of the open card
 * @param at the place of the field
 * @returns the new draft and the place of the copy, null when the card is full or has no such field. The copy comes
 *   behind the last view of the list: the others keep their keys ({@link fieldKey}), and with them what is typed there.
 */
export function duplicateField(
  draft: Draft,
  index: number,
  at: number,
): { readonly draft: Draft; readonly place: number } | null {
  const fields = draft.cards[index]?.fields ?? [];
  const field = fields[at];
  if (field === undefined || fields.length >= CUSTOMAPI_MAX_FIELDS) return null;
  const path = JSON.stringify(field.path);
  const place = fields.findLastIndex((each) => JSON.stringify(each.path) === path) + 1;
  return { draft: changeFields(draft, index, (all) => all.toSpliced(place, 0, field)), place };
}

/**
 * The setup of a draft, without the empty cards.
 * @param draft the draft
 * @returns the setup, or why it cannot be saved
 */
export function setupOf(
  draft: Draft,
): { readonly setup: CustomapiSetup } | { problem: "empty" | "tooLarge" } {
  const cards = filledCards(draft);
  if (cards.length === 0) return { problem: "empty" };
  const setup = { ...draft, cards };
  return fitsSettings(setup) ? { setup } : { problem: "tooLarge" };
}

/**
 * The key of a field on its card, under which the editor remembers what is open. A list can be on a card more than once.
 * @param fields the fields of the card
 * @param index the place of the field
 * @returns the key
 */
export function fieldKey(fields: readonly Field[], index: number): string {
  const key = JSON.stringify(fields[index]?.path);
  const before = fields.slice(0, index).filter(({ path }) => JSON.stringify(path) === key).length;
  return before === 0 ? key : `${key}#${before}`;
}

/**
 * The key of a column.
 * @param field the key of its list
 * @param column the column
 * @returns the key
 */
export function columnKey(field: string, column: Column): string {
  return `${field} ${JSON.stringify(column.path)}`;
}
