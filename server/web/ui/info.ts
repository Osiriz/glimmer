/**
 * The "i" buttons behind the fields that need an explanation, as in the Windows app: a button opens its text as a
 * popover that floats at the button (`.info-btn` and `.info-panel` of the shared style sheet). The links in a text are
 * made only for the addresses of `shared/app/infoLinks.ts`.
 */

import { setRichText } from "../../../src/renderer/i18n";
import { type InfoLinkUrl, isInfoLinkUrl } from "../../../src/shared/app/infoLinks";
import { t } from "../../../src/shared/i18n/translate";
import type { MessageKey } from "../../../src/shared/i18n/messages";
import { el, uid } from "./dom";

/**
 * The text behind the "i" button of a field: the same texts as the info panels of the Windows app, as far as they are
 * true in a container.
 */
export interface InfoSpec {
  /** The accessible name of the button. */
  readonly label: MessageKey;
  /** One paragraph per text (they may contain `**bold**` and backticks). */
  readonly texts: readonly MessageKey[];
  /** Links below the texts; only the addresses of `shared/app/infoLinks.ts` are ever made links. */
  readonly links?: readonly { readonly url: InfoLinkUrl; readonly text: MessageKey }[];
}

/**
 * Let a button open and close a popover.
 * @param button the "i" button
 * @param panel the popover
 */
export function wireInfo(button: HTMLButtonElement, panel: HTMLElement): void {
  // The button opens and closes the popover by itself and becomes its anchor (the style sheet places the popover at
  // it); a click elsewhere and Esc close it (popover="auto").
  button.popoverTargetElement = panel;
  panel.addEventListener("toggle", (event) => {
    button.setAttribute("aria-expanded", String((event as ToggleEvent).newState === "open"));
  });
}

/**
 * Make the links of a part of the page safe: an allowed address opens in a new tab without a referrer, any other
 * link loses its address.
 * @param root the part of the page
 */
export function secureLinks(root: ParentNode): void {
  for (const link of root.querySelectorAll<HTMLAnchorElement>("a.info-link")) {
    if (isInfoLinkUrl(link.getAttribute("href"))) {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    } else {
      link.removeAttribute("href");
    }
  }
}

/**
 * The button and the popover of a field.
 * @param info what the text says
 * @returns the button for the label row and the popover (put it next to the row)
 */
export function infoParts(info: InfoSpec): {
  readonly button: HTMLButtonElement;
  readonly panel: HTMLElement;
} {
  const id = uid("info");
  const button = el("button", {
    class: "info-btn",
    text: "i",
    attrs: { type: "button", "aria-expanded": "false", "aria-controls": id, "aria-label": t(info.label) },
  });
  const panel = el("div", { class: "info-panel", attrs: { id, role: "note", popover: "" } });
  for (const key of info.texts) {
    const paragraph = el("p");
    setRichText(paragraph, t(key));
    panel.append(paragraph);
  }
  for (const link of info.links ?? []) {
    panel.append(el("p", {}, el("a", { class: "info-link", text: t(link.text), attrs: { href: link.url } })));
  }
  secureLinks(panel);
  wireInfo(button, panel);
  return { button, panel };
}
