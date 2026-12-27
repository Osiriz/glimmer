/** What the app does with the Uptime Kuma form: the address of the status page and the colours are sent to the main process, which polls. */

import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import { parseStatusPageUrl } from "../model";
import { UPTIMEKUMA_COLORS } from "../settings";
import { uptimekuma } from "./bridge";
import { uptimekumaCardForm } from "./form";

export const uptimekumaActions = cardFormActions({
  mode: "uptimekuma",
  label: "Uptime Kuma",
  form: uptimekumaCardForm,
  bridge: uptimekuma,
  look: {
    colors: UPTIMEKUMA_COLORS,
    restyle: ({ primary, secondary }, { uptimekumaTheme }) =>
      uptimekuma.setStyle(primary, secondary, uptimekumaTheme),
  },
  start: ({ uptimekumaUrl, uptimekumaTheme }, { primary, secondary }) =>
    parseStatusPageUrl(uptimekumaUrl) === null
      ? null
      : () => uptimekuma.start(uptimekumaUrl, primary, secondary, uptimekumaTheme),
});
