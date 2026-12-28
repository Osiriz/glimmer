/** What the app does with the Uptime Kuma form: the address of the status page and the colours are sent to the main process, which polls. */

import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import { parseStatusPageUrl } from "../model";
import { UPTIMEKUMA_COLORS } from "../settings";
import { uptimekumaStart, uptimekumaStyle } from "../start";
import { uptimekuma } from "./bridge";
import { uptimekumaCardForm } from "./form";

export const uptimekumaActions = cardFormActions({
  mode: "uptimekuma",
  label: "Uptime Kuma",
  form: uptimekumaCardForm,
  bridge: uptimekuma,
  look: {
    colors: UPTIMEKUMA_COLORS,
    restyle: (colors, saved) => uptimekuma.setStyle(...uptimekumaStyle(saved, colors)),
  },
  start: (saved, colors) =>
    parseStatusPageUrl(saved.uptimekumaUrl) === null
      ? null
      : () => uptimekuma.start(...uptimekumaStart(saved, colors)),
});
