/**
 * The warning line under the Pi-hole form: over plain http to another PC the password travels
 * unencrypted. Kept apart from options.ts so the settings module can use it without an import cycle.
 */

import { t } from "../../../shared/i18n/translate";
import { isPlainHttpToOtherHost } from "../../../sourcekit/plainHttp";
import { normalizePiholeUrl } from "../model";
import { piholeLoginHint, piholeUrlInput } from "./elements";

/** Warn that the Pi-hole password travels unencrypted (not for this PC or https://). */
export function updatePiholeLoginHint(): void {
  piholeLoginHint.textContent = isPlainHttpToOtherHost(normalizePiholeUrl(piholeUrlInput.value))
    ? t("plainHttp.password")
    : "";
}
