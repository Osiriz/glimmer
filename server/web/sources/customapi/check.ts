/** What the form of an own card sends. What the card shows and its address are set up in the editor. */

import type { CustomapiSetup } from "../../../../src/sources/customapi/model";
import type { OwnCardLook } from "../../../../src/sources/customapi/ownCards";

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
): Readonly<Record<string, unknown>> {
  return { action: "save", id, isNew, setup, connection };
}

/**
 * The change that gives a card its colours, and shows it.
 * @param id the card
 * @param look its colours
 * @returns the change
 */
export function cardLook(id: string, look: OwnCardLook): Readonly<Record<string, unknown>> {
  const { hue, hue2, theme, useAppColors } = look;
  return { action: "look", id, hue, hue2, theme, useAppColors };
}
