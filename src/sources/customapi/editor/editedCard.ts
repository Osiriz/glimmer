/** What the editor asks about the card it is opened for. Both variants keep their cards elsewhere, but answer alike. */

import type { CustomapiSetup } from "../model";
import type { OwnCard } from "../ownCards";

/** The answers, as part of the host of the editor. */
export interface EditedCard {
  /** @returns the id of the card, "new" for one that is not saved yet */
  readonly draftKey: () => string;
  /** @returns the saved setup, null when there is none */
  readonly saved: () => CustomapiSetup | null;
  /** @returns the names of the other cards */
  readonly otherNames: () => readonly string[];
  /** @returns whether an address is stored */
  readonly hasConnection: () => boolean;
}

/**
 * Answer for a card. Everything is read anew each time: the cards change while the editor is open.
 * @param id the id of the card; a new one can get another when another page took it
 * @param cards the saved cards
 * @param stored the ids an address is stored for
 * @returns the answers
 */
export function editedCard(
  id: () => string,
  cards: () => readonly Pick<OwnCard, "id" | "setup">[],
  stored: () => readonly string[],
): EditedCard {
  const card = (): Pick<OwnCard, "id" | "setup"> | undefined => cards().find((each) => each.id === id());
  return {
    draftKey: () => card()?.id ?? "new",
    saved: () => card()?.setup ?? null,
    otherNames: () =>
      cards()
        .filter((each) => each.id !== id())
        .map(({ setup }) => setup.title),
    hasConnection: () => stored().includes(id()),
  };
}
