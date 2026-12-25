/** The form of Uptime Kuma. Thin DOM code: the rules are in `check.ts`. */

import type { FormKit, SourceForm } from "../../ui/formKit";
import { checkUptimekuma } from "./check";

/**
 * Build the form.
 * @param kit what it is built with
 * @returns the fields and their check
 */
export function uptimekumaForm(kit: FormKit): SourceForm {
  const url = kit.text("uptimekumaUrl", "uptimekuma.urlLabel", {
    value: kit.draft.uptimekumaUrl,
    maxLength: 2048,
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
    nodes: [
      url.root,
      kit.theme("uptimekumaTheme"),
      ...kit.colors({
        follow: "uptimekumaUseAppColors",
        primary: "uptimekumaHue",
        secondary: "uptimekumaHue2",
      }),
    ],
    check: () => checkUptimekuma(kit.draft, url.input.value),
  };
}
