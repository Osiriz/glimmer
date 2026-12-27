/** The form of Uptime Kuma, for the app window and the page of the server. Thin DOM code: the rules are in `check.ts`. */

import type { FormParts, SourceForm } from "../../../sourcekit/form/formParts";
import { UPTIMEKUMA_URL_MAX_LENGTH } from "../model";
import { UPTIMEKUMA_COLORS } from "../settings";
import { checkUptimekuma } from "./check";

/**
 * Build the form.
 * @param parts what it is built with
 * @returns the fields and their check
 */
export function uptimekumaForm(parts: FormParts): SourceForm {
  const url = parts.text("uptimekumaUrl", "uptimekuma.urlLabel", {
    value: parts.draft.uptimekumaUrl,
    maxLength: UPTIMEKUMA_URL_MAX_LENGTH,
    placeholder: "http://192.168.1.10:3001/status/home",
    info: {
      label: "uptimekuma.urlInfoLabel",
      texts: [
        "uptimekuma.urlInfo1",
        "uptimekuma.urlInfo2",
        "uptimekuma.urlInfo3",
        "uptimekuma.urlInfo4",
        "uptimekuma.urlInfo5",
        "uptimekuma.urlInfo6",
        "uptimekuma.urlInfo7",
      ],
    },
  });
  return {
    nodes: [url.root, parts.theme("uptimekumaTheme"), ...parts.colors(UPTIMEKUMA_COLORS)],
    check: () => checkUptimekuma(parts.draft, url.input.value),
  };
}
