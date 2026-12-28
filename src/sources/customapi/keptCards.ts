/**
 * Own cards that this version cannot read, because a newer one saved them and the user went back. They are neither shown
 * nor changed: each stays in the settings file as it is, at its place in the list and in the rotation, until a newer version
 * reads it again or the user deletes it. It is always the whole card: with parts of it, the next save would lose the rest.
 */

import * as z from "zod";
import { OWN_CARDS_MAX, OwnCardIdSchema, OwnCardSchema, ownMode } from "./ownCards";
import type { OwnCard } from "./ownCards";

/** What the pages learn about such a card. */
export const KeptNameSchema = z.object({ id: OwnCardIdSchema, name: z.string().max(200) });
export type KeptName = z.infer<typeof KeptNameSchema>;

/** Which cards have a stored address (never the address itself), and which ones this version cannot read. */
export const CustomapiStatusSchema = z.object({
  hasKey: z.boolean(),
  encryptionAvailable: z.boolean(),
  stored: z.array(z.string()),
  kept: z.array(KeptNameSchema),
});
export type CustomapiStatus = z.infer<typeof CustomapiStatusSchema>;

/** A card that stays as it is. */
export interface KeptCard extends KeptName {
  /** What is saved. */
  readonly value: object;
  /** Its place in the saved list. */
  readonly place: number;
  /** Its place in the saved rotation, null when it is not in it. */
  readonly turn: number | null;
}

/** The least that makes something a card: without an id of today it could not be found again. */
const AnyCardSchema = z.object({
  id: OwnCardIdSchema,
  setup: z.object({ title: z.string().catch("") }).catch({ title: "" }),
});

/** The part of the settings the cards are in. */
interface WithCards {
  readonly customapiCards: readonly OwnCard[];
  readonly switcherOrder: readonly string[];
}

/**
 * Take the cards this version cannot use out of saved settings: the unreadable ones and those beyond the limit.
 * @param raw the saved settings, unvalidated
 * @returns the settings without them, which are read as usual, and the cards
 */
export function takeOutKeptCards(raw: object): { readable: object; kept: KeptCard[] } {
  const { customapiCards, switcherOrder }: { customapiCards?: unknown; switcherOrder?: unknown } = raw;
  if (!Array.isArray(customapiCards)) return { readable: raw, kept: [] };
  const cards: readonly unknown[] = customapiCards;
  const order: readonly unknown[] = Array.isArray(switcherOrder) ? switcherOrder : [];
  /** The ids that are taken: those of the cards that are used, then those of the kept ones too. */
  const ids = new Set<string>();
  for (const card of cards) {
    const { data } = OwnCardSchema.safeParse(card);
    if (data !== undefined && ids.size < OWN_CARDS_MAX) ids.add(data.id);
  }
  const kept: KeptCard[] = [];
  for (const [place, value] of cards.entries()) {
    const { data } = AnyCardSchema.safeParse(value);
    if (data === undefined || ids.has(data.id)) continue;
    ids.add(data.id);
    const turn = order.indexOf(ownMode(data.id));
    kept.push({
      id: data.id,
      name: data.setup.title.trim().slice(0, 200),
      value: value as object,
      place,
      turn: turn === -1 ? null : turn,
    });
  }
  if (kept.length === 0) return { readable: raw, kept };
  const values = new Set<unknown>(kept.map(({ value }) => value));
  return { readable: { ...raw, customapiCards: cards.filter((card) => !values.has(card)) }, kept };
}

/**
 * Put the kept cards back at their places, to save them with the settings.
 * @param settings the settings
 * @param kept the cards, as they were taken out
 * @returns what is written
 */
export function withKeptCards(settings: WithCards, kept: readonly KeptCard[]): object {
  if (kept.length === 0) return settings;
  const customapiCards: object[] = [...settings.customapiCards];
  for (const { place, value } of kept) customapiCards.splice(place, 0, value);
  const switcherOrder = [...settings.switcherOrder];
  const inRotation = kept.flatMap(({ id, turn }) => (turn === null ? [] : [{ id, turn }]));
  for (const { id, turn } of inRotation.toSorted((a, b) => a.turn - b.turn)) {
    switcherOrder.splice(turn, 0, ownMode(id));
  }
  return { ...settings, customapiCards, switcherOrder };
}
