/** The values of the sample as a list with a search, and the buttons that put them on a card. */

import { t } from "../../../shared/i18n/translate";
import type { Sample } from "../sample";
import { button, el, redraw, signButton, textField } from "./dom";
import { canAdd } from "./listSetup";
import { wholeEntries } from "../sample";
import { pathText, treeRows } from "./sampleTree";
import type { TreeRow } from "./sampleTree";

/** What the list shows. */
export interface SampleListState {
  readonly sample: Sample | null;
  /** Whether an address is stored. */
  readonly isStored: boolean;
  /** The rows that are on the open card. */
  readonly used: ReadonlySet<string>;
}

/** What a click in the list does. */
export interface SampleListActions {
  readonly toggle: (row: TreeRow) => void;
  /** Show the text with the sample for an AI. */
  readonly showAi: () => void;
}

/** The list and its search field. */
export interface SampleList {
  readonly nodes: readonly HTMLElement[];
  readonly draw: () => void;
}

/**
 * Build the list.
 * @param state what it shows now
 * @param actions what its buttons do
 * @returns the list
 */
export function sampleList(state: () => SampleListState, actions: SampleListActions): SampleList {
  let search = "";
  const toggled = new Map<string, boolean>();
  const tree = el("ul", { class: "capi-tree", attrs: { "aria-label": t("customapi.values") } });

  const treeRow = (row: TreeRow, now: SampleListState): HTMLElement => {
    const isUsed = now.used.has(row.key);
    // The buttons name the whole path: many rows have the same name.
    const name = pathText(row.path) || t("customapi.answer");
    const node = el("li", { class: "capi-row", attrs: { title: name } });
    node.style.setProperty("--depth", String(row.depth));
    node.classList.toggle("is-used", isUsed);
    const { open } = row;
    node.append(
      open === null
        ? el("span", { class: "capi-fold" })
        : signButton(
            open ? "▾" : "▸",
            t("customapi.expand", { name }),
            () => {
              toggled.set(row.key, !open);
              draw();
            },
            `fold ${row.key}`,
            open,
          ),
      el("span", { class: "capi-name", text: row.name || name }),
    );
    if (row.type !== "none")
      node.append(el("span", { class: "capi-chip", text: t(`customapi.type.${row.type}`) }));
    // A list the sample holds only in part has its length of the answer.
    const whole =
      row.type === "list" && now.sample !== null ? wholeEntries(now.sample, row.value, "list") : null;
    node.append(el("span", { class: "capi-value", text: whole === null ? row.text : String(whole) }));
    if (canAdd(row, now.sample?.format ?? "json")) {
      const add = row.type === "list" || row.type === "object" ? "customapi.addList" : "customapi.addField";
      node.append(
        signButton(
          isUsed ? "✓" : "+",
          t(isUsed ? "customapi.takeOff" : add, { name }),
          () => actions.toggle(row),
          `add ${row.key}`,
        ),
      );
    }
    return node;
  };

  const draw = (): void => {
    const now = state();
    forAi.hidden = now.sample === null;
    if (now.sample === null) {
      const text = t(now.isStored ? "customapi.noSampleStored" : "customapi.noSample");
      redraw(tree, [el("li", { class: "capi-empty", text })]);
      return;
    }
    const rows = treeRows(now.sample.data, toggled, search);
    redraw(
      tree,
      rows.length === 0
        ? [el("li", { class: "capi-empty", text: t("customapi.nothingFound") })]
        : rows.map((row) => treeRow(row, now)),
    );
  };

  const find = textField({
    label: t("customapi.search"),
    value: "",
    maxLength: 100,
    placeholder: t("customapi.search"),
    focusKey: "",
    onInput: (text) => {
      search = text;
      draw();
    },
  });
  const forAi = button(t("customapi.aiOpen"), actions.showAi, { class: "capi-add" });
  return { nodes: [find, tree, forAi], draw };
}
