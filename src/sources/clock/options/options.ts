/** What the app does with the Clock form: the colours and the variant are sent to the main process. The time comes from this PC. */

import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import { CLOCK_COLORS } from "../settings";
import { clock } from "./bridge";
import { clockCardForm } from "./form";

export const clockActions = cardFormActions({
  mode: "clock",
  label: "Clock",
  form: clockCardForm,
  bridge: clock,
  look: {
    colors: CLOCK_COLORS,
    restyle: ({ primary, secondary }, { clockMinimal }) => clock.setStyle(primary, secondary, clockMinimal),
  },
  start:
    ({ clockMinimal }, { primary, secondary }) =>
    () =>
      clock.start(primary, secondary, clockMinimal),
});
