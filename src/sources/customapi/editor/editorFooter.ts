/** The bottom of the editor: its buttons, what was said last, and the questions that take the place of the buttons. */

import { t } from "../../../shared/i18n/translate";
import { announce, button, el } from "./dom";

/** What the buttons do. */
export interface FooterActions {
  readonly undo: () => void;
  readonly close: () => void;
  readonly save: () => void;
  readonly remove: () => void;
  /** @returns whether there is something to delete */
  readonly canRemove: () => boolean;
  /** Something else was said: the offer to undo ends. */
  readonly said: () => void;
}

/** The bottom of the editor. */
export interface EditorFooter {
  readonly node: HTMLElement;
  readonly save: HTMLButtonElement;
  readonly erase: HTMLButtonElement;
  /** Say something; it takes the place of what was said before, and of the offer to undo. */
  readonly say: (text: string, failed?: boolean) => void;
  /** Offer to undo, next to what was just said. */
  readonly offerUndo: () => void;
  /**
   * Ask before something is lost, in place of the buttons.
   * @param question the question
   * @param yes the button that does it
   * @param action what it does
   */
  readonly ask: (question: string, yes: string, action: () => void) => void;
  /** Show the buttons. */
  readonly showButtons: () => void;
  /** Show the button that deletes everything only when there is something to delete. */
  readonly showErase: () => void;
  /** @returns whether a question was shown, which is taken back */
  readonly takeBack: () => boolean;
}

/**
 * Build the bottom of the editor.
 * @param actions what the buttons do
 * @returns its element and how it changes
 */
export function editorFooter(actions: FooterActions): EditorFooter {
  const node = el("div", { class: "capi-footer" });
  const message = el("p", { class: "form-status", attrs: { role: "status" } });
  const undo = button(t("customapi.undo"), actions.undo);
  const save = button(t("customapi.save"), actions.save, { class: "btn-primary" });
  /** Takes the question back while one is shown. */
  let goOn: (() => void) | null = null;

  const say = (text: string, failed = false): void => {
    announce(message, text);
    message.classList.toggle("form-status-error", failed);
    actions.said();
    undo.hidden = true;
  };
  const showErase = (): void => {
    erase.hidden = !actions.canRemove();
  };
  const showButtons = (): void => {
    goOn = null;
    showErase();
    node.replaceChildren(erase, message, undo, button(t("common.close"), actions.close), save);
  };
  const ask = (question: string, yes: string, action: () => void): void => {
    goOn = () => {
      showButtons();
      save.focus();
    };
    const no = button(t("customapi.goOn"), goOn);
    node.replaceChildren(
      el("p", { class: "capi-question", text: question, attrs: { role: "alert" } }),
      no,
      button(yes, action, { class: "btn-secondary capi-danger" }),
    );
    no.focus();
  };
  const erase = button(
    t("customapi.remove"),
    () => ask(t("customapi.askRemove"), t("customapi.remove"), actions.remove),
    { class: "btn-secondary capi-danger" },
  );

  return {
    node,
    save,
    erase,
    say,
    offerUndo: () => {
      undo.hidden = false;
    },
    ask,
    showButtons,
    showErase,
    takeBack: () => {
      if (goOn === null) return false;
      goOn();
      return true;
    },
  };
}
