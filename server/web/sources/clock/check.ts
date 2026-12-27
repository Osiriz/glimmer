/** What the form of the clock may send and when it is valid. */

import type { AppSettings } from "../../../../src/shared/settings";
import { formCheck, type FormCheck, pick } from "../../../../src/sourcekit/form/check";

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
