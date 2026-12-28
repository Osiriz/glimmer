/** What the app does with the OpenRouter form: the budget and the key are sent to the main process, which polls. */

import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import { OpenrouterStatusSchema } from "../model";
import { openrouterStart } from "../start";
import { openrouter } from "./bridge";
import { openrouterCardForm } from "./form";

export const openrouterActions = cardFormActions({
  mode: "openrouter",
  label: "OpenRouter",
  form: openrouterCardForm,
  bridge: openrouter,
  secret: { store: openrouter, status: OpenrouterStatusSchema, required: true, removed: "common.keyDeleted" },
  start: (saved) => () => openrouter.start(...openrouterStart(saved)),
});
