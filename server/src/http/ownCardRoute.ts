/**
 * The route that saves, recolours and deletes one own card with its address. Only the card is sent, never the whole list: two open
 * pages do not overwrite each other's cards, and the request stays small. The changes run one after the other.
 */

import { redactPaths } from "../../../src/shared/diagnostics/redactPaths";
import { errorMessage } from "../../../src/shared/diagnostics/errorMessage";
import {
  cardWithSetup,
  isOwnMode,
  nameProblem,
  OWN_CARDS_MAX,
  ownMode,
  ownModes,
  withCard,
} from "../../../src/sources/customapi/ownCards";
import type { OwnCard } from "../../../src/sources/customapi/ownCards";
import type { ContentController } from "../sources/contentController";
import type { ServerScreenMode } from "../sources/sourceTable";
import type { SettingsStore } from "../../../src/core/settingsStore";
import type { ApiResult } from "./apiRegistrar";
import { OwnCardChangeSchema } from "./ownCardChange";
import type { OwnCardChange } from "./ownCardChange";

/** What the route needs. */
export interface OwnCardDeps {
  readonly store: Pick<SettingsStore, "get" | "update">;
  readonly controller: Pick<ContentController, "applyChange">;
  /** The mode on the display. */
  readonly current: () => ServerScreenMode | null;
  /** Call a channel of the source modules. */
  readonly invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
  readonly publish: () => void;
}

/**
 * An answer to a change that cannot be made.
 * @param error the code
 * @returns the answer
 */
const conflict = (error: string): ApiResult => ({ status: 409, body: { ok: false, error } });

/**
 * Make the route.
 * @param deps the parts of the server
 * @returns answers a body
 */
export function createOwnCardRoute(deps: OwnCardDeps): (body: unknown) => Promise<ApiResult> {
  /**
   * Save the list and put on the display what belongs there.
   * @param cards the new list
   * @param show the mode to show, null to leave the display alone unless its card is gone
   * @returns the answer
   */
  const store = async (cards: readonly OwnCard[], show: ServerScreenMode | null): Promise<ApiResult> => {
    const result = await deps.store.update({
      customapiCards: cards,
      ...(show === null ? {} : { screenMode: show }),
    });
    if (!result.ok) return { status: 500, body: { ok: false, error: "writeFailed" } };
    const current = deps.current();
    const isGone = current !== null && isOwnMode(current) && !ownModes(cards).includes(current);
    const showAgain = show !== null || isGone;
    // Another card that is deleted leaves the display alone: the list is what every card is made of.
    const changed = showAgain ? result.changed : result.changed.filter((key) => key !== "customapiCards");
    const apply =
      showAgain && !changed.includes("screenMode") ? [...changed, "screenMode" as const] : changed;
    const outcome = await deps.controller.applyChange(apply);
    deps.publish();
    return { status: 200, body: { ok: true, changed: result.changed, outcome } };
  };

  /**
   * Call a channel that saves or deletes an address.
   * @param channel the channel
   * @param args its arguments
   * @returns the answer when it failed, null when it is done
   */
  const secret = async (channel: string, ...args: unknown[]): Promise<ApiResult | null> => {
    try {
      await deps.invoke(channel, ...args);
      return null;
    } catch (error) {
      return { status: 422, body: { ok: false, error: redactPaths(errorMessage(error)) } };
    }
  };

  const save = async (body: Extract<OwnCardChange, { action: "save" }>): Promise<ApiResult> => {
    const { id, isNew, setup, connection } = body;
    const cards = deps.store.get().customapiCards;
    const known = cards.find((card) => card.id === id);
    if (isNew !== (known === undefined)) return conflict(isNew ? "ownCardExists" : "ownCardGone");
    if (isNew && cards.length >= OWN_CARDS_MAX) return conflict("ownCardsFull");
    const others = cards.filter((card) => card !== known).map((card) => card.setup.title);
    if (nameProblem(setup.title, others) !== null) return conflict("ownCardName");
    // The address goes first, as in the app: a card is not saved for an address that could not be.
    const failed = connection === null ? null : await secret("customapi:saveSecret", id, connection);
    if (failed !== null) return failed;
    const answer = await store(withCard(cards, cardWithSetup(cards, id, setup)), ownMode(id));
    // Nothing would ever delete the address of a card that is not in the list.
    if (answer.status !== 200 && isNew && connection !== null) await secret("customapi:clearSecret", id);
    return answer;
  };

  const run = async (body: OwnCardChange): Promise<ApiResult> => {
    if (body.action === "save") return save(body);
    const cards = deps.store.get().customapiCards;
    const known = cards.find((card) => card.id === body.id);
    if (body.action === "look") {
      if (known === undefined) return conflict("ownCardGone");
      const { hue, hue2, theme, useAppColors } = body;
      return store(withCard(cards, { ...known, hue, hue2, theme, useAppColors }), ownMode(body.id));
    }
    const failed = await secret("customapi:clearSecret", body.id);
    return (
      failed ??
      store(
        cards.filter((card) => card !== known),
        null,
      )
    );
  };

  let queue: Promise<unknown> = Promise.resolve();
  return (raw) => {
    const body = OwnCardChangeSchema.safeParse(raw);
    if (!body.success) {
      return Promise.resolve({ status: 400, body: { ok: false, error: "invalidArguments" } });
    }
    const answer = queue.then(() => run(body.data));
    queue = answer.catch(() => undefined);
    return answer;
  };
}
