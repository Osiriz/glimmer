/** What the app does with the OpenRouter form: the budget and the key are sent to the main process, which polls. */

import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import { OpenrouterStatusSchema, parseBudget } from "../model";
import { openrouter } from "./bridge";
import { openrouterCardForm } from "./form";

export const openrouterActions = cardFormActions({
  mode: "openrouter",
  label: "OpenRouter",
  form: openrouterCardForm,
  bridge: openrouter,
  secret: { store: openrouter, status: OpenrouterStatusSchema, required: true, removed: "common.keyDeleted" },
  // A saved budget that is no amount does not stop the card: it shows none.
  start: ({ openrouterBudget }) => {
    const budget = parseBudget(openrouterBudget);
    return () => openrouter.start(budget.ok ? budget.value : null);
  },
});
