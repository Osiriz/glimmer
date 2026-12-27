/** The frame around the fields of a source: the button that loads the form, the other buttons and the line below them. */

import { t } from "../../shared/i18n/translate";
import { el } from "./dom";

/** The frame on the screen. */
export interface FormFrame {
  readonly root: HTMLFormElement;
  readonly loadButton: HTMLButtonElement;
  /**
   * Show the line below the buttons.
   * @param text the text, "" clears the line
   * @param failed whether it tells about a failure
   */
  readonly say: (text: string, failed?: boolean) => void;
}

/**
 * Build the frame.
 * @param nodes the fields
 * @param buttons the buttons behind the one that loads the form
 * @param onSubmit the form was sent
 * @returns the frame
 */
export function formFrame(
  nodes: readonly HTMLElement[],
  buttons: readonly HTMLButtonElement[],
  onSubmit: () => void,
): FormFrame {
  const loadButton = el("button", {
    class: "btn-secondary",
    text: t("common.load"),
    attrs: { type: "submit" },
  });
  const status = el("p", { class: "form-status", attrs: { role: "status" } });
  const root = el(
    "form",
    { class: "form-row form-row--stack", attrs: { novalidate: "" } },
    ...nodes,
    el("div", { class: "button-row" }, loadButton, ...buttons),
    status,
  );
  root.addEventListener("submit", (event) => {
    event.preventDefault();
    onSubmit();
  });
  return {
    root,
    loadButton,
    say: (text, failed = false) => {
      status.textContent = text;
      status.classList.toggle("form-status-error", failed);
    },
  };
}
