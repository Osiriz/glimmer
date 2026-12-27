/** What the form of Uptime Kuma may send and when it is valid. */

import type { AppSettings } from "../../../../src/shared/settings";
import { parseStatusPageUrl } from "../../../../src/sources/uptimekuma/model";
import { formCheck, type FormCheck, pick } from "../../../../src/sourcekit/form/check";

/**
 * Check the form.
 * @param draft the settings of the controls
 * @param url what the user typed as the address of the status page
 * @returns the settings to send, or the text for the address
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
