/** What the form of Uptime Kuma may save and when it is valid. */

import type { AppSettings } from "../../../shared/settings";
import { parseStatusPageUrl } from "../model";
import { formCheck, type FormCheck, pick } from "../../../sourcekit/form/check";

/**
 * Check the form.
 * @param draft the settings of the controls
 * @param url what the user typed as the address of the status page
 * @returns the settings to save, or the text for the address
 */
export function checkUptimekuma(draft: AppSettings, url: string): FormCheck {
  const uptimekumaUrl = url.trim();
  return formCheck(
    { uptimekumaUrl: parseStatusPageUrl(uptimekumaUrl) === null ? "uptimekuma.urlInvalid" : null },
    {
      uptimekumaUrl,
      ...pick(draft, ["uptimekumaTheme", "uptimekumaUseAppColors", "uptimekumaHue", "uptimekumaHue2"]),
    },
  );
}
