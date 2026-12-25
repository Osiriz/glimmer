/**
 * The warning line under the AdGuard Home form: over plain http to another PC the login travels
 * unencrypted. Kept apart from options.ts so the settings module can use it without an import cycle.
 */

import { t } from "../../../shared/i18n/translate";
import { isPlainHttpToOtherHost } from "../../../sourcekit/plainHttp";
import { normalizeAdguardhomeUrl } from "../model";
import { adguardhomeLoginHint, adguardhomeUrlInput } from "./elements";

/** Warn that a login travels unencrypted (not for this PC or https://). */
export function updateAdguardhomeLoginHint(): void {
  adguardhomeLoginHint.textContent = isPlainHttpToOtherHost(
    normalizeAdguardhomeUrl(adguardhomeUrlInput.value),
  )
    ? t("plainHttp.login")
    : "";
}
