/** The form of Unraid, for the app window and the page of the server. Thin DOM code: the rules are in `check.ts`. */

import type { FormParts, SourceForm } from "../../../sourcekit/form/formParts";
import { normalizeServerUrl, SERVER_URL_MAX_LENGTH } from "../../../sourcekit/serverUrl";
import type { UnraidSettings } from "../settings";
import { checkUnraid } from "./check";

/**
 * Build the form.
 * @param parts what it is built with
 * @param saved the saved settings
 * @returns the fields and their check
 */
export function unraidForm(parts: FormParts, saved: UnraidSettings): SourceForm {
  const url = parts.text("unraidUrl", "unraid.urlLabel", {
    value: saved.unraidUrl,
    maxLength: SERVER_URL_MAX_LENGTH,
    placeholder: "http://tower.local",
    info: { label: "unraid.urlInfoLabel", texts: ["unraid.urlInfo"] },
  });
  const key = parts.secret("common.apiKey", {
    placeholder: "common.apiKey",
    removeLabel: "common.removeStoredKey",
    info: { label: "unraid.keyInfoLabel", texts: ["unraid.keyInfo1", "unraid.keyInfo2"] },
    thisPcInfo: "unraid.keyInfo3",
  });
  return {
    nodes: [url.root, key.root, parts.plainHttpHint(url, key, normalizeServerUrl, "plainHttp.apiKey")],
    check: () => checkUnraid({ url: url.input.value, key: key.input.value }, parts.hasSecret),
  };
}
