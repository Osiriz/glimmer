/** What the form of the clock may send and when it is valid. */

import type { AppSettings } from "../../../../src/shared/settings";
import { formCheck, type FormCheck, pick } from "../../formCheck";

/**
 * Check the form: colours and a checkbox are always fine.
 * @param draft the settings of the controls
 * @returns the settings to send
 */
export function checkClock(draft: AppSettings): FormCheck {
  return formCheck(
    {},
    pick(draft, ["clockUseAppColors", "clockHuePrimary", "clockHueSecondary", "clockMinimal"]),
  );
}
