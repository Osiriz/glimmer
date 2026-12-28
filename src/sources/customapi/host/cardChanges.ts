/**
 * Saves, recolours and deletes one own card together with its address, for the app and the server alike. The changes run
 * one after the other, so each is checked against the list the one before it left.
 */

import type { SettingsStore } from "../../../core/settingsStore";
import { errorMessage } from "../../../shared/diagnostics/errorMessage";
import type { CardList, OwnCardChange, OwnCardOutcome, OwnCardProblem } from "../cardChange";
import { cardWithSetup, nameProblem, OWN_CARDS_MAX, ownMode, withCard } from "../ownCards";
import type { OwnCard, OwnMode } from "../ownCards";

/** What a change needs. */
export interface CardChangeDeps {
  readonly settings: Pick<SettingsStore, "get" | "update">;
  /** Store the address and the login of a card. */
  readonly saveAddress: (id: string, connection: string) => Promise<void>;
  /** Delete them, and stop asking the address. */
  readonly deleteAddress: (id: string) => Promise<void>;
}

/**
 * A change that was not made.
 * @param error why
 * @param message more about it, for a failed address
 * @returns the outcome
 */
const refused = (error: OwnCardProblem, message = ""): OwnCardOutcome => ({ ok: false, error, message });

/**
 * Store or delete an address.
 * @param run does it
 * @returns the outcome when it failed, null when it is done
 */
async function address(run: () => Promise<void>): Promise<OwnCardOutcome | null> {
  try {
    await run();
    return null;
  } catch (error) {
    return refused("address", errorMessage(error));
  }
}

/**
 * Make the function that changes cards.
 * @param deps the settings and the stored addresses
 * @returns makes a change; a problem is an outcome, no rejection
 */
export function createCardChanges(deps: CardChangeDeps): (change: OwnCardChange) => Promise<OwnCardOutcome> {
  const { settings } = deps;

  /**
   * Save the list.
   * @param cards the new list
   * @param chosen the card to select, null to leave the selection alone unless its card is gone
   * @returns the outcome
   */
  const store = async (cards: readonly OwnCard[], chosen: OwnMode | null): Promise<OwnCardOutcome> => {
    const result = await settings.update({
      customapiCards: cards,
      ...(chosen === null ? {} : { screenMode: chosen }),
    });
    if (!result.ok) return refused("writeFailed");
    const { customapiCards, screenMode, switcherOrder } = result.settings;
    const list: CardList = { customapiCards, screenMode, switcherOrder };
    return { ok: true, changed: [...result.changed], settings: list };
  };

  const save = async (change: Extract<OwnCardChange, { action: "save" }>): Promise<OwnCardOutcome> => {
    const { id, isNew, setup, connection } = change;
    const cards = settings.get().customapiCards;
    const known = cards.find((card) => card.id === id);
    if (isNew !== (known === undefined)) return refused(isNew ? "ownCardExists" : "ownCardGone");
    if (isNew && cards.length >= OWN_CARDS_MAX) return refused("ownCardsFull");
    const others = cards.filter((card) => card !== known).map((card) => card.setup.title);
    if (nameProblem(setup.title, others) !== null) return refused("ownCardName");
    // The address goes first: a card is not saved for an address that could not be.
    const failed = connection === null ? null : await address(() => deps.saveAddress(id, connection));
    if (failed !== null) return failed;
    const outcome = await store(withCard(cards, cardWithSetup(cards, id, setup)), ownMode(id));
    // Nothing would ever delete the address of a card that is not in the list.
    if (!outcome.ok && isNew && connection !== null) await address(() => deps.deleteAddress(id));
    return outcome;
  };

  const run = async (change: OwnCardChange): Promise<OwnCardOutcome> => {
    if (change.action === "save") return save(change);
    const cards = settings.get().customapiCards;
    const known = cards.find((card) => card.id === change.id);
    if (change.action === "look") {
      if (known === undefined) return refused("ownCardGone");
      const { id, hue, hue2, theme, useAppColors } = change;
      return store(withCard(cards, { ...known, hue, hue2, theme, useAppColors }), ownMode(id));
    }
    // The card stays when its address could not be deleted, so that it can be tried again.
    const failed = await address(() => deps.deleteAddress(change.id));
    const others = cards.filter((card) => card !== known);
    return failed ?? store(others, null);
  };

  let queue: Promise<unknown> = Promise.resolve();
  return (change) => {
    const outcome = queue.then(() => run(change));
    queue = outcome.catch(() => undefined);
    return outcome;
  };
}
