/** The form of AdGuard Home, for the app window and the page of the server. Thin DOM code: the rules are in `check.ts`. */

import type { FormParts, SourceForm } from "../../../sourcekit/form/formParts";
import { ADGUARDHOME_URL_MAX_LENGTH, normalizeAdguardhomeUrl } from "../model";
import type { AdguardhomeSettings } from "../settings";
import { checkAdguardhome } from "./check";

/**
 * Build the form.
 * @param parts what it is built with
 * @param saved the saved settings
 * @returns the fields and their check
 */
export function adguardhomeForm(parts: FormParts, saved: AdguardhomeSettings): SourceForm {
  const url = parts.text("adguardhomeUrl", "adguardhome.urlLabel", {
    value: saved.adguardhomeUrl,
    maxLength: ADGUARDHOME_URL_MAX_LENGTH,
    placeholder: "http://192.168.1.2",
    info: { label: "adguardhome.urlInfoLabel", texts: ["adguardhome.urlInfo"] },
  });
  const { root, user, password } = parts.login({
    userLabel: "adguardhome.userLabel",
    userPlaceholder: "adguardhome.userPlaceholder",
    info: { label: "adguardhome.loginInfoLabel", texts: ["adguardhome.loginInfo1"] },
    thisPcInfo: "adguardhome.loginInfo2",
  });
  return {
    nodes: [url.root, root, parts.plainHttpHint(url, password, normalizeAdguardhomeUrl, "plainHttp.login")],
    check: () =>
      checkAdguardhome({ url: url.input.value, user: user.input.value, password: password.input.value }),
  };
}
