/**
 * The own cards that this version cannot read, listed below the button for a new one on both pages. Such a card can only be
 * deleted; it is not in the dropdown.
 */

import { t } from "../../../shared/i18n/translate";
import { button, el } from "../../../sourcekit/form/dom";
import type { KeptName } from "../keptCards";

/**
 * Prepare the list.
 * @param host where it goes, a `<ul>`
 * @param remove deletes a card; its answer is what went wrong, null when it is deleted
 * @param afterwards what gets the focus once a card is deleted
 * @returns shows the cards; nothing is drawn again while they are the same
 */
export function mountKeptCards(
  host: HTMLElement,
  remove: (id: string) => Promise<string | null>,
  afterwards: HTMLElement,
): (kept: readonly KeptName[]) => void {
  const row = ({ id, name }: KeptName): HTMLElement => {
    const problem = el("p", { class: "form-status form-status-error", attrs: { role: "alert" } });
    const actions = el("div", { class: "kept-card-actions" });
    const offer = (): HTMLButtonElement => {
      const erase = button(t("customapi.remove"), ask, { class: "btn-secondary" });
      actions.replaceChildren(erase);
      return erase;
    };
    const run = async (): Promise<void> => {
      actions.replaceChildren();
      const failure = await remove(id);
      problem.textContent = failure ?? "";
      if (failure === null) afterwards.focus();
      else offer().focus();
    };
    const ask = (): void => {
      problem.textContent = "";
      const keep = button(t("customapi.keep"), () => offer().focus(), { class: "btn-secondary" });
      const yes = button(t("customapi.remove"), () => void run(), { class: "btn-secondary capi-danger" });
      actions.replaceChildren(
        el("p", { text: t("customapi.askRemove"), attrs: { role: "alert" } }),
        keep,
        yes,
      );
      keep.focus();
    };
    offer();
    const text = t("customapi.kept", { name: name === "" ? t("mode.customapi") : name });
    return el("li", { class: "kept-card" }, el("p", { text }), actions, problem);
  };

  let drawn = "[]";
  return (kept) => {
    const next = JSON.stringify(kept);
    if (next === drawn) return;
    drawn = next;
    host.replaceChildren(...kept.map(row));
    host.hidden = kept.length === 0;
  };
}
