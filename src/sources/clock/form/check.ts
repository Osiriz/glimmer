/** What the form of the clock may save and when it is valid. */

import type { AppSettings } from "../../../shared/settings";
import { formCheck, type FormCheck, pick } from "../../../sourcekit/form/check";

/**
 * Check the form: colours and a checkbox are always fine.
 * @param draft the settings of the controls
 * @returns the settings to save
 */
export function checkClock(draft: AppSettings): FormCheck {
  return formCheck(
    {},
    pick(draft, ["clockUseAppColors", "clockHuePrimary", "clockHueSecondary", "clockMinimal"]),
  );
}
