/** The middle of the editor: the open card with its values, or with its list. */

import { t } from "../../../shared/i18n/translate";
import type { DataValue } from "../answer";
import { CUSTOMAPI_NAME_MAX_LENGTH } from "../model";
import type { Display, Field, ListSetup, Path } from "../model";
import { entriesOf, valueAt } from "../paths";
import type { FieldView } from "../view";
import { detailBlock, detailControls, lookControl } from "./displayControls";
import type { DisplayEditing } from "./displayControls";
import { dropdown, el, labelled, signButton, textField } from "./dom";
import { changeCard, changeFields, moved } from "./draft";
import type { Draft, ValuesDraft } from "./draft";
import { detectDisplay } from "../values";
import type { CardPreview } from "./preview";
import { lastName, listChoices, pathsInEntries, pathText, stepText } from "./sampleTree";

/** What the pane works with. */
export interface CardPaneDeps {
  readonly draft: () => Draft;
  readonly active: () => number;
  /** The sample, null without one. */
  readonly data: () => DataValue;
  readonly hasSample: () => boolean;
  /**
   * Take a changed draft.
   * @param redraw whether the pane has to be drawn anew
   */
  readonly change: (draft: Draft, redraw: boolean) => void;
  /** The fields whose details are open, by their path. */
  readonly expanded: Set<string>;
  readonly redraw: () => void;
}

/**
 * Write a value as the card would show it.
 * @param node where it goes
 * @param view the value, undefined when there is none
 */
function writeValue(node: HTMLElement, view: FieldView | undefined): void {
  const dot = view?.dot ?? null;
  node.replaceChildren();
  if (dot !== null) node.append(el("i", { class: "capi-dot", attrs: { "data-tone": dot } }));
  if (view === undefined) return;
  node.append(view.text);
  node.dataset["level"] = view.level;
  node.title = view.text;
}

/**
 * The dropdowns for the entries of the lists on the way to a value.
 * @param deps the editor
 * @param path the path
 * @param focusKey finds a dropdown again
 * @param onChange called with the new path
 * @returns one control per list
 */
function entryControls(
  deps: CardPaneDeps,
  path: Path,
  focusKey: string,
  onChange: (path: Path) => void,
): HTMLElement[] {
  return listChoices(path, deps.data()).map(({ at, steps }) => {
    const label = t("customapi.entry", { list: pathText(path.slice(0, at)) || t("customapi.answer") });
    const choices = steps.map((step) => ({
      value: JSON.stringify(step),
      text: step.step === "index" ? t("customapi.position", { number: step.index + 1 }) : stepText(step),
    }));
    const pick = (value: string): void => {
      const step = steps.find((each) => JSON.stringify(each) === value);
      if (step) onChange(path.with(at, step));
    };
    return labelled(
      label,
      dropdown(label, [{ choices }], JSON.stringify(path[at]), pick, `${focusKey}entry${at}`),
    );
  });
}

/**
 * One value of a card.
 * @param deps the editor
 * @param field the value
 * @param index its place
 * @returns the row and the node of its current value
 */
function fieldRow(
  deps: CardPaneDeps,
  field: Field,
  index: number,
): { readonly row: HTMLElement; readonly now: HTMLElement } {
  const key = JSON.stringify(field.path);
  const focusKey = `field ${key} `;
  const active = deps.active();
  const update = (change: (field: Field) => Field, redraw: boolean): void =>
    deps.change(
      changeFields(deps.draft(), active, (fields) =>
        fields.map((each, at) => (at === index ? change(each) : each)),
      ),
      redraw,
    );
  const move = (from: number, to: number): void =>
    deps.change(
      changeFields(deps.draft(), active, (fields) => moved(fields, from, to)),
      true,
    );
  const editing: DisplayEditing = {
    display: field.display,
    value: valueAt(deps.data(), field.path),
    graph: true,
    focusKey,
    onChange: (display, redraw) => update((each) => ({ ...each, display }), redraw),
  };
  const details = [
    ...detailControls(editing),
    ...entryControls(deps, field.path, focusKey, (path) => {
      // The new path is a new key: the details stay open.
      deps.expanded.add(JSON.stringify(path));
      update((each) => ({ ...each, path }), true);
    }),
  ];
  const open = deps.expanded.has(key) && details.length > 0;

  const grip = signButton(
    "⠿",
    t("customapi.move", { name: field.label }),
    () => undefined,
    `${focusKey}grip`,
  );
  grip.classList.add("capi-grip");
  grip.draggable = true;
  grip.addEventListener("keydown", (event) => {
    const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (step === 0) return;
    event.preventDefault();
    move(index, index + step);
  });
  const now = el("span", { class: "capi-now" });
  const row = el(
    "li",
    { class: "capi-field" },
    el(
      "div",
      { class: "capi-field-row" },
      grip,
      textField({
        label: t("customapi.fieldName"),
        value: field.label,
        maxLength: CUSTOMAPI_NAME_MAX_LENGTH,
        placeholder: t("customapi.fieldName"),
        focusKey: `${focusKey}name`,
        onInput: (label) => update((each) => ({ ...each, label: label.trim() }), false),
      }),
      lookControl(editing),
      now,
      details.length === 0
        ? el("span")
        : signButton(
            open ? "▴" : "▾",
            t(open ? "customapi.lessOptions" : "customapi.moreOptions", { name: field.label }),
            () => {
              if (open) deps.expanded.delete(key);
              else deps.expanded.add(key);
              deps.redraw();
            },
            `${focusKey}more`,
          ),
      signButton(
        "×",
        t("customapi.removeField", { name: field.label }),
        () =>
          deps.change(
            changeFields(deps.draft(), active, (fields) => fields.filter((_, at) => at !== index)),
            true,
          ),
        `${focusKey}remove`,
      ),
    ),
    el("code", { class: "capi-path", text: pathText(field.path) }),
    open ? detailBlock(details) : null,
  );
  grip.addEventListener("dragstart", (event) => {
    event.dataTransfer?.setData("text/x-capi-field", String(index));
    event.dataTransfer?.setDragImage(row, 12, 16);
  });
  row.addEventListener("dragover", (event) => {
    if (event.dataTransfer?.types.includes("text/x-capi-field") !== true) return;
    event.preventDefault();
    row.classList.add("is-drop-target");
  });
  row.addEventListener("dragleave", () => row.classList.remove("is-drop-target"));
  row.addEventListener("drop", (event) => {
    event.preventDefault();
    row.classList.remove("is-drop-target");
    const from = event.dataTransfer?.getData("text/x-capi-field") ?? "";
    if (from !== "") move(Number(from), index);
  });
  return { row, now };
}

/**
 * The values of a card.
 * @param deps the editor
 * @param card the card
 * @returns the nodes and how the current values are written
 */
function valuesPart(
  deps: CardPaneDeps,
  card: ValuesDraft,
): { readonly nodes: HTMLElement[]; readonly show: (preview: CardPreview) => void } {
  if (card.fields.length === 0) {
    const text = t(deps.hasSample() ? "customapi.emptyCard" : "customapi.emptyCardNoSample");
    return { nodes: [el("p", { class: "capi-empty", text })], show: () => undefined };
  }
  const rows = card.fields.map((field, index) => fieldRow(deps, field, index));
  return {
    nodes: [el("ul", { class: "capi-fields" }, ...rows.map(({ row }) => row))],
    show: ({ fields }) => rows.forEach(({ now }, index) => writeValue(now, fields[index])),
  };
}

/**
 * The list of a card.
 * @param deps the editor
 * @param card the card
 * @returns the nodes and how the current values are written
 */
function listPart(
  deps: CardPaneDeps,
  card: ListSetup,
): { readonly nodes: HTMLElement[]; readonly show: (preview: CardPreview) => void } {
  const active = deps.active();
  const update = (changes: Partial<ListSetup>, redraw: boolean): void =>
    deps.change(
      changeCard(deps.draft(), active, (each) => (each.type === "list" ? { ...each, ...changes } : each)),
      redraw,
    );
  const entries = entriesOf(valueAt(deps.data(), card.path)) ?? [];
  const found = pathsInEntries(entries);
  /**
   * The paths of the sample; a saved one that is not in it stays an entry.
   * @param path the path now
   * @returns the entries of the dropdown
   */
  const choicesFor = (path: Path): { value: string; text: string }[] => {
    const paths = found.map((each) => each.path);
    const known = paths.some((each) => JSON.stringify(each) === JSON.stringify(path));
    return (known ? paths : [path, ...paths]).map((each) => ({
      value: JSON.stringify(each),
      text: pathText(each) || t("customapi.wholeEntry"),
    }));
  };
  const nodes = [
    el("code", { class: "capi-path", text: pathText(card.path) || t("customapi.answer") }),
    labelled(
      t("customapi.rowName"),
      dropdown(
        t("customapi.rowName"),
        [{ choices: choicesFor(card.name) }],
        JSON.stringify(card.name),
        (value) => update({ name: JSON.parse(value) as Path }, false),
        "list name",
      ),
    ),
    labelled(
      t("customapi.rowValue"),
      dropdown(
        t("customapi.rowValue"),
        [
          { choices: [{ value: "", text: t("customapi.noValue") }] },
          { choices: card.value ? choicesFor(card.value.path) : choicesFor(found[0]?.path ?? []) },
        ],
        card.value ? JSON.stringify(card.value.path) : "",
        (value) => {
          const picked = found.find(({ path }) => JSON.stringify(path) === value);
          const display = picked && detectDisplay(lastName(picked.path), picked.value);
          update({ value: picked && display ? { path: picked.path, display } : null }, true);
        },
        "list value",
      ),
    ),
  ];
  const { value } = card;
  if (value !== null) {
    const sample = entries.map((entry) => valueAt(entry, value.path)).find((each) => each !== undefined);
    const editing: DisplayEditing = {
      display: value.display,
      value: sample,
      graph: false,
      focusKey: "list ",
      onChange: (display: Display, redraw) => update({ value: { path: value.path, display } }, redraw),
    };
    nodes.push(labelled(t("customapi.look"), lookControl(editing)));
    const details = detailControls(editing);
    if (details.length > 0) nodes.push(detailBlock(details));
  }
  const way = entryControls(deps, card.path, "list ", (path) => update({ path }, true));
  if (way.length > 0) nodes.push(detailBlock(way));
  const rows = el("ul", { class: "capi-rows" });
  nodes.push(rows);
  return {
    nodes,
    show: ({ fields }) =>
      rows.replaceChildren(
        ...fields.slice(0, 5).map((view) => {
          const now = el("span", { class: "capi-now" });
          writeValue(now, view);
          return el("li", {}, el("span", { text: view.label }), now);
        }),
      ),
  };
}

/**
 * Draw the open card.
 * @param deps the editor
 * @returns the nodes and how the current values are written
 */
export function cardPane(deps: CardPaneDeps): {
  readonly nodes: HTMLElement[];
  readonly show: (preview: CardPreview) => void;
} {
  const active = deps.active();
  const card = deps.draft().cards[active] as Draft["cards"][number];
  const title = labelled(
    t("customapi.cardName"),
    textField({
      label: t("customapi.cardName"),
      value: card.title,
      maxLength: CUSTOMAPI_NAME_MAX_LENGTH,
      focusKey: `card ${active} name`,
      onInput: (text) =>
        deps.change(
          changeCard(deps.draft(), active, (each) => ({ ...each, title: text.trim() })),
          false,
        ),
    }),
  );
  const part = card.type === "list" ? listPart(deps, card) : valuesPart(deps, card);
  return { nodes: [title, ...part.nodes], show: part.show };
}
