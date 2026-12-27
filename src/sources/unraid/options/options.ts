/** What the app does with the Unraid form: the address and the key are sent to the main process, which polls. */

import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import { normalizeServerUrl } from "../../../sourcekit/serverUrl";
import { UnraidStatusSchema } from "../model";
import { unraid } from "./bridge";
import { unraidCardForm } from "./form";

export const unraidActions = cardFormActions({
  mode: "unraid",
  label: "Unraid",
  form: unraidCardForm,
  bridge: unraid,
  secret: { store: unraid, status: UnraidStatusSchema, required: true, removed: "common.keyDeleted" },
  start: ({ unraidUrl }) => {
    const origin = normalizeServerUrl(unraidUrl);
    return origin === null ? null : () => unraid.start(origin);
  },
});
