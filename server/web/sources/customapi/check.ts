/** What the form of an own card sends. What the card shows and its address are set up in the editor. */

import type { CustomapiSetup } from "../../../../src/sources/customapi/model";
import type { OwnCard, OwnCardLook } from "../../../../src/sources/customapi/ownCards";
import type { OwnCardChange } from "../../../../src/sources/customapi/cardChange";

/**
 * The change that saves what the editor hands over, and shows the card.
 * @param id the card
 * @param isNew whether it is not in the list yet
 * @param setup what it shows
 * @param connection the typed address and login, null to keep the stored ones
 * @returns the change
 */
export function savedCard(
  id: string,
  isNew: boolean,
  setup: CustomapiSetup,
  connection: string | null,
): OwnCardChange {
  return { action: "save", id, isNew, setup, connection };
}

/**
 * How to go on when the server already has the id of a new card: either its answer to our own save was lost, or
 * another page took the id meanwhile.
 * @param cards the cards of the server
 * @param id the id
 * @param title the name of the new card
 * @param connection the typed address and login, null for none
 * @returns "update" for our own card, "newId" for that of somebody else, null when there is no way
 */
export function afterExists(
  cards: readonly Pick<OwnCard, "id" | "setup">[],
  id: string,
  title: string,
  connection: string | null,
): "update" | "newId" | null {
  const known = cards.find((card) => card.id === id);
  if (known === undefined) return null;
  if (known.setup.title === title) return "update";
  // Without an address of its own the card cannot move to another id.
  return connection === null ? null : "newId";
}

/**
 * The change that gives a card its colours, and shows it.
 * @param id the card
 * @param look its colours
 * @returns the change
 */
export function cardLook(id: string, look: OwnCardLook): OwnCardChange {
  const { hue, hue2, theme, useAppColors, roundSection } = look;
  return { action: "look", id, hue, hue2, theme, useAppColors, roundSection };
}
