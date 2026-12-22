/**
 * The warning line under the Unraid form: the API key is sent to the
 * server the user typed, and over plain http to another PC it travels unencrypted (the
 * LibreHardwareMonitor and Pi-hole forms have the same warning). Kept apart from options.ts so the settings
 * module can use it without an import cycle.
 */

import { t } from "../../../shared/i18n/translate";
import { unraidLoginHint, unraidUrlInput } from "./elements";
import { isPlainHttpToOtherHost } from "../../../sourcekit/plainHttp";
import { normalizeServerUrl } from "../../../sourcekit/serverUrl";

/** Warn that the Unraid API key travels unencrypted (not for this PC or https://). */
export function updateUnraidLoginHint(): void {
  unraidLoginHint.textContent = isPlainHttpToOtherHost(normalizeServerUrl(unraidUrlInput.value))
    ? t("plainHttp.apiKey")
    : "";
}
