/** The form of Pi-hole, for the app window and the page of the server. Thin DOM code: the rules are in `check.ts`. */

import type { FormParts, SourceForm } from "../../../sourcekit/form/formParts";
import { normalizePiholeUrl, PIHOLE_PASSWORD_MAX_LENGTH, PIHOLE_URL_MAX_LENGTH } from "../model";
import type { PiholeSettings } from "../settings";
import { checkPihole } from "./check";

/**
 * Build the form.
 * @param parts what it is built with
 * @param saved the saved settings
 * @returns the fields and their check
 */
export function piholeForm(parts: FormParts, saved: PiholeSettings): SourceForm {
  const url = parts.text("piholeUrl", "pihole.urlLabel", {
    value: saved.piholeUrl,
    maxLength: PIHOLE_URL_MAX_LENGTH,
    placeholder: "http://pi.hole",
    info: { label: "pihole.urlInfoLabel", texts: ["pihole.urlInfo"] },
  });
  const password = parts.secret("common.password", {
    removeLabel: "common.removeStoredPassword",
    placeholder: "common.password",
    maxLength: PIHOLE_PASSWORD_MAX_LENGTH,
    info: { label: "pihole.passwordInfoLabel", texts: ["pihole.passwordInfo1"] },
    thisPcInfo: "pihole.passwordInfo2",
  });
  return {
    nodes: [
      url.root,
      password.root,
      parts.plainHttpHint(url, password, normalizePiholeUrl, "plainHttp.password"),
    ],
    check: () => checkPihole({ url: url.input.value, password: password.input.value }, parts.hasSecret),
  };
}
