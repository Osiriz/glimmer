/** What the app does with the Pi-hole form: the address and the password are sent to the main process, which polls. */

import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import { normalizePiholeUrl, PiholeStatusSchema } from "../model";
import { pihole } from "./bridge";
import { piholeCardForm } from "./form";

export const piholeActions = cardFormActions({
  mode: "pihole",
  label: "Pi-hole",
  form: piholeCardForm,
  bridge: pihole,
  secret: { store: pihole, status: PiholeStatusSchema, required: true, removed: "pihole.passwordDeleted" },
  start: ({ piholeUrl }) => {
    const origin = normalizePiholeUrl(piholeUrl);
    return origin === null ? null : () => pihole.start(origin);
  },
});
