/** The form of Unraid. Thin DOM code: the rules are in `check.ts`. */

import type { FormKit, SourceForm } from "../../ui/formKit";
import { checkUnraid } from "./check";

/**
 * Build the form.
 * @param kit what it is built with
 * @returns the fields and their check
 */
export function unraidForm(kit: FormKit): SourceForm {
  const url = kit.text("unraidUrl", "unraid.urlLabel", {
    value: kit.draft.unraidUrl,
    maxLength: 2048,
    placeholder: "http://tower.local",
    info: { label: "unraid.urlInfoLabel", texts: ["unraid.urlInfo"] },
  });
  const key = kit.secret("common.apiKey", {
    removeLabel: "common.removeStoredKey",
    info: { label: "unraid.keyInfoLabel", texts: ["unraid.keyInfo1", "unraid.keyInfo2"] },
  });
  return {
    nodes: [url.root, key.root],
    check: () => checkUnraid({ url: url.input.value, key: key.input.value }, kit.hasSecret),
  };
}
