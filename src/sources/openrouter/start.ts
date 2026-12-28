/** What the OpenRouter card starts with, worked out from the saved settings: the same in the app and on the server (D116). */

import type { IpcArgs } from "../../shared/ipc";
import { parseBudget } from "./model";
import type { OpenrouterSettings } from "./settings";

/**
 * The arguments that start the card. A saved budget that is no amount does not stop it: it shows none.
 * @param saved the saved settings
 * @returns the arguments of `openrouter:start`
 */
export function openrouterStart(
  saved: Pick<OpenrouterSettings, "openrouterBudget">,
): IpcArgs<"openrouter:start"> {
  const budget = parseBudget(saved.openrouterBudget);
  return [budget.ok ? budget.value : null];
}
