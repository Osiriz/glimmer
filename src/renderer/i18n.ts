/**
 * Draws the texts of the catalogue into the page: every element that names a key (`data-i18n`,
 * `data-i18n-rich`, `data-i18n-attrs`, see shared/i18n/bindings.ts) gets its text in the language of
 * this run. Texts are set as text, never as HTML.
 */

import { parseAttributeBindings } from "../shared/i18n/bindings";
import { isMessageKey } from "../shared/i18n/messages";
import { parseRich } from "../shared/i18n/rich";
import { t } from "../shared/i18n/translate";

/**
 * Put a text with `**bold**` and `` `code` `` into an element.
 * @param element the element whose content is replaced
 * @param text the text
 */
export function setRichText(element: Element, text: string): void {
  element.replaceChildren(
    ...parseRich(text).map((part) => {
      if (part.kind === "text") return document.createTextNode(part.text);
      const node = document.createElement(part.kind === "bold" ? "b" : "code");
      node.textContent = part.text;
      return node;
    }),
  );
}

/**
 * Fill every element below a root that names a text of the catalogue.
 * @param root the part of the page to fill (default: the whole document)
 */
export function applyTranslations(root: ParentNode = document): void {
  for (const element of root.querySelectorAll("[data-i18n]")) {
    const key = element.getAttribute("data-i18n") ?? "";
    if (isMessageKey(key)) element.textContent = t(key);
  }
  for (const element of root.querySelectorAll("[data-i18n-rich]")) {
    const key = element.getAttribute("data-i18n-rich") ?? "";
    if (isMessageKey(key)) setRichText(element, t(key));
  }
  for (const element of root.querySelectorAll("[data-i18n-attrs]")) {
    for (const { attribute, key } of parseAttributeBindings(element.getAttribute("data-i18n-attrs") ?? "")) {
      if (isMessageKey(key)) element.setAttribute(attribute, t(key));
    }
  }
}
