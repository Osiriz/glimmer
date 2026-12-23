/**
 * The info buttons ("i") behind the fields that need an explanation: a button opens or closes its
 * text as a popover that floats at the button, and the links in that text open in the user's
 * browser. The buttons and texts are in index.html (`.info-btn` with `aria-controls` pointing at
 * its `.info-panel popover`); this file only wires them. A link is opened through the main process,
 * which knows the few allowed addresses (shared/app/infoLinks.ts); the page itself never navigates.
 */

import { appInfo, logger } from "../elements";
import { ipcErrorMessage } from "../ipcErrors";
import { isInfoLinkUrl } from "../../shared/app/infoLinks";

/** Wire every info button and every link of an info text. */
export function wireInfoHints(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>(".info-btn")) {
    const panel = document.getElementById(button.getAttribute("aria-controls") ?? "");
    if (!panel) continue;
    // The button opens and closes the popover by itself and becomes its anchor (styles.css places
    // the popover at it); light dismiss and Esc come with popover="auto".
    button.popoverTargetElement = panel;
    panel.addEventListener("toggle", (event) => {
      button.setAttribute("aria-expanded", String(event.newState === "open"));
    });
  }

  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>("a.info-link");
    if (!link) return;
    event.preventDefault();
    const url = link.getAttribute("href");
    if (!isInfoLinkUrl(url) || !appInfo) return;
    appInfo
      .openExternal(url)
      .catch((error: unknown) => logger.warn(`Could not open the link: ${ipcErrorMessage(error)}`));
  });
}
