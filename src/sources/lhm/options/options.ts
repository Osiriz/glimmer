/**
 * What the app does with the LibreHardwareMonitor form: the address, the look and the optional login are sent to the main
 * process, which polls. The card also starts while LibreHardwareMonitor is not running: it says so and keeps trying.
 */

import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import { LhmStatusSchema, normalizeLhmEndpoint } from "../model";
import { LHM_COLORS } from "../settings";
import { lhm } from "./bridge";
import { lhmCardForm } from "./form";

export const lhmActions = cardFormActions({
  mode: "lhm",
  label: "LibreHardwareMonitor",
  form: lhmCardForm,
  bridge: lhm,
  secret: { store: lhm, status: LhmStatusSchema, required: false, removed: "common.loginDeleted" },
  look: {
    colors: LHM_COLORS,
    restyle: ({ primary, secondary }, { lhmTheme }) => lhm.setStyle(primary, secondary, lhmTheme),
  },
  apply: ({ lhmLayout, lhmHistory }) => {
    if (lhmLayout !== undefined) lhm.setLayout(lhmLayout);
    if (lhmHistory !== undefined) lhm.setHistory(lhmHistory);
  },
  start: (saved, { primary, secondary }) => {
    const { lhmHost, lhmPort, lhmTheme, lhmLayout, lhmHistory } = saved;
    if (!saved.lhmConfigured || normalizeLhmEndpoint(lhmHost, lhmPort) === null) return null;
    return () => lhm.start(lhmHost, lhmPort, primary, secondary, lhmTheme, lhmLayout, lhmHistory);
  },
});
