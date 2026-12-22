/** The form of Pi-hole. Thin DOM code: the rules are in `check.ts`. */

import type { FormKit, SourceForm } from "../../ui/formKit";
import { checkPihole } from "./check";

/**
 * Build the form.
 * @param kit what it is built with
 * @returns the fields and their check
 */
export function piholeForm(kit: FormKit): SourceForm {
  const url = kit.text("piholeUrl", "pihole.urlLabel", {
    value: kit.draft.piholeUrl,
    maxLength: 2048,
    placeholder: "http://pi.hole",
    info: { label: "pihole.urlInfoLabel", texts: ["pihole.urlInfo"] },
  });
  const password = kit.secret("common.password", {
    removeLabel: "common.removeStoredPassword",
    info: { label: "pihole.passwordInfoLabel", texts: ["pihole.passwordInfo1"] },
  });
  return {
    nodes: [url.root, password.root],
    check: () => checkPihole({ url: url.input.value, password: password.input.value }, kit.hasSecret),
  };
}
