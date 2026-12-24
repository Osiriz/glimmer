/** The form of the website. Thin DOM code: the rules are in `check.ts`. */

import type { FormKit, SourceForm } from "../../ui/formKit";
import { checkWebsite } from "./check";

/**
 * Build the form.
 * @param kit what it is built with
 * @returns the fields and their check
 */
export function websiteForm(kit: FormKit): SourceForm {
  const url = kit.text("websiteUrl", "website.url", {
    value: kit.draft.websiteUrl,
    maxLength: 2048,
    placeholder: "https://example.com/",
    info: { label: "website.urlInfoLabel", texts: ["website.urlInfo1", "web.setup.info"] },
  });
  return {
    nodes: [url.root],
    check: () => checkWebsite(url.input.value),
    afterLoad: { label: "website.setup", run: () => kit.ctx.setUpWebsite() },
  };
}
