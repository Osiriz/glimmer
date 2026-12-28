/**
 * The route that saves, recolours and deletes one own card with its address. The source module makes the change, as in the app
 * (`src/sources/customapi/host/cardChanges.ts`); what belongs on the display afterwards is decided here. The requests run one after the
 * other.
 */

import { redactPaths } from "../../../src/shared/diagnostics/redactPaths";
import { OwnCardChangeSchema, OwnCardOutcomeSchema } from "../../../src/sources/customapi/cardChange";
import type { OwnCardChange } from "../../../src/sources/customapi/cardChange";
import { isOwnMode, ownModes } from "../../../src/sources/customapi/ownCards";
import type { ContentController } from "../sources/contentController";
import type { ServerScreenMode } from "../sources/sourceTable";
import type { ApiResult } from "./apiRegistrar";

/** What the route needs. */
export interface OwnCardDeps {
  readonly controller: Pick<ContentController, "applyChange">;
  /** The mode on the display. */
  readonly current: () => ServerScreenMode | null;
  /** Call a channel of the source modules. */
  readonly invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
  readonly publish: () => void;
}

/**
 * Make the route.
 * @param deps the parts of the server
 * @returns answers a body
 */
export function createOwnCardRoute(deps: OwnCardDeps): (body: unknown) => Promise<ApiResult> {
  const run = async (change: OwnCardChange): Promise<ApiResult> => {
    const outcome = OwnCardOutcomeSchema.parse(await deps.invoke("customapi:change", change));
    if (!outcome.ok) {
      const { error, message } = outcome;
      if (error === "address") return { status: 422, body: { ok: false, error: redactPaths(message) } };
      return { status: error === "writeFailed" ? 500 : 409, body: { ok: false, error } };
    }
    const current = deps.current();
    const isGone =
      current !== null && isOwnMode(current) && !ownModes(outcome.settings.customapiCards).includes(current);
    const showAgain = change.action !== "remove" || isGone;
    // Another card that is deleted leaves the display alone: the list is what every card is made of.
    const changed = showAgain ? outcome.changed : outcome.changed.filter((key) => key !== "customapiCards");
    const apply =
      showAgain && !changed.includes("screenMode") ? [...changed, "screenMode" as const] : changed;
    const shown = await deps.controller.applyChange(apply);
    deps.publish();
    return { status: 200, body: { ok: true, changed: outcome.changed, outcome: shown } };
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
