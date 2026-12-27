/** What the app does with the AdGuard Home form: the address and the login are sent to the main process, which polls. */

import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import { AdguardhomeStatusSchema, normalizeAdguardhomeUrl } from "../model";
import { adguardhome } from "./bridge";
import { adguardhomeCardForm } from "./form";

export const adguardhomeActions = cardFormActions({
  mode: "adguardhome",
  label: "AdGuard Home",
  form: adguardhomeCardForm,
  bridge: adguardhome,
  secret: {
    store: adguardhome,
    status: AdguardhomeStatusSchema,
    required: false,
    removed: "common.loginDeleted",
  },
  start: ({ adguardhomeUrl }) => {
    const origin = normalizeAdguardhomeUrl(adguardhomeUrl);
    return origin === null ? null : () => adguardhome.start(origin);
  },
});
