/** The form of AdGuard Home. Thin DOM code: the rules are in `check.ts`. */

import { t } from "../../../../src/shared/i18n/translate";
import { el } from "../../../../src/sourcekit/form/dom";
import type { FormKit, SourceForm } from "../../ui/formKit";
import { checkAdguardhome } from "./check";

/**
 * Build the form.
 * @param kit what it is built with
 * @returns the fields and their check
 */
export function adguardhomeForm(kit: FormKit): SourceForm {
  const url = kit.text("adguardhomeUrl", "adguardhome.urlLabel", {
    value: kit.draft.adguardhomeUrl,
    maxLength: 2048,
    placeholder: "http://192.168.1.2",
    info: { label: "adguardhome.urlInfoLabel", texts: ["adguardhome.urlInfo"] },
  });
  const user = kit.text("user", "adguardhome.userLabel", {
    value: "",
    maxLength: 128,
    placeholder: t("adguardhome.userPlaceholder"),
    info: { label: "adguardhome.loginInfoLabel", texts: ["adguardhome.loginInfo1"] },
  });
  const password = kit.text("secret", "common.password", {
    value: "",
    maxLength: 256,
    secret: true,
    placeholder: t("common.password"),
  });
  kit.addRemover("common.removeStoredLogin");
  return {
    nodes: [url.root, el("div", { class: "form-row form-row--even" }, user.root, password.root)],
    check: () =>
      checkAdguardhome({ url: url.input.value, user: user.input.value, password: password.input.value }),
  };
}
