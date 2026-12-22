/** The form of the clock. Thin DOM code: the rules are in `check.ts`. */

import type { FormKit, SourceForm } from "../../ui/formKit";
import { checkClock } from "./check";

/**
 * Build the form.
 * @param kit what it is built with
 * @returns the fields and their check
 */
export function clockForm(kit: FormKit): SourceForm {
  return {
    nodes: [
      ...kit.colors(
        { follow: "clockUseAppColors", primary: "clockHuePrimary", secondary: "clockHueSecondary" },
        { label: "clock.infoLabel", texts: ["clock.info3"] },
      ),
      kit.flag("clockMinimal", "clock.minimal"),
    ],
    check: () => checkClock(kit.draft),
  };
}
