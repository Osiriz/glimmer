/** The form of the clock, for the app window and the page of the server. Thin DOM code: the rules are in `check.ts`. */

import type { FormParts, SourceForm } from "../../../sourcekit/form/formParts";
import { CLOCK_COLORS } from "../settings";
import { checkClock } from "./check";

/**
 * Build the form.
 * @param parts what it is built with
 * @returns the fields and their check
 */
export function clockForm(parts: FormParts): SourceForm {
  return {
    nodes: [
      ...parts.colors(CLOCK_COLORS, {
        label: "clock.infoLabel",
        texts: [...parts.thisPc("clock.info1"), "clock.info2", "clock.info3", ...parts.thisPc("clock.info4")],
      }),
      parts.flag("clockMinimal", "clock.minimal"),
    ],
    check: () => checkClock(parts.draft),
  };
}
