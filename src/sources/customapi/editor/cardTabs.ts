/** The tabs above the open card: one per card, a new one, and moving or removing the open one. */

import { t } from "../../../shared/i18n/translate";
import { button, el, redraw, signButton } from "./dom";
import { hasRoomForCard } from "./draft";
import type { Draft } from "./draft";
import type { CardPreview } from "./preview";

/** What a click on the tabs does. */
export interface TabActions {
  readonly open: (index: number) => void;
  readonly add: () => void;
  readonly move: (step: number) => void;
  /** @param name the name of the removed card */
  readonly remove: (name: string) => void;
}

/** What the tabs show. */
export interface TabState {
  readonly draft: Draft;
  readonly active: number;
  /** What the cards would show, none without a sample. */
  readonly previews: readonly CardPreview[];
}

/**
 * Draw the tabs.
 * @param place where they go
 * @param state what they show
 * @param actions what their buttons do
 */
export function drawCardTabs(place: HTMLElement, state: TabState, actions: TabActions): void {
  const { draft, active, previews } = state;
  const nameOf = (index: number): string =>
    draft.cards[index]?.title || t("customapi.cardNumber", { number: index + 1 });
  const nodes: HTMLElement[] = draft.cards.map((_card, index) => {
    const name = nameOf(index);
    const hidden = previews[index]?.hidden ?? 0;
    const tab = button(name, () => actions.open(index), {
      class: "capi-tab",
      text: hidden > 0 ? `${name} +${hidden}` : name,
      attrs: { "aria-pressed": String(index === active), "data-focus": `tab ${index}` },
    });
    if (hidden > 0) {
      tab.title = t("customapi.tabHidden", { count: hidden });
      tab.setAttribute("aria-label", `${name}. ${tab.title}`);
    }
    return tab;
  });
  if (hasRoomForCard(draft)) {
    nodes.push(
      button(`+ ${t("customapi.card")}`, () => actions.add(), {
        class: "capi-tab capi-tab-new",
        attrs: { "data-focus": "tab new" },
      }),
    );
  }
  const tools = el("span", { class: "capi-tools" });
  if (draft.cards.length > 1) {
    tools.append(
      signButton("◂", t("customapi.cardLeft"), () => actions.move(-1), "card left"),
      signButton("▸", t("customapi.cardRight"), () => actions.move(1), "card right"),
    );
  }
  tools.append(
    signButton("×", t("customapi.removeCard"), () => actions.remove(nameOf(active)), "card remove"),
  );
  redraw(place, [...nodes, tools]);
}
