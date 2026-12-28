/** The row of a value or of an attribute in the editor: its name, its look, its current value and its options. */

import { t } from "../../../shared/i18n/translate";
import type { DataValue } from "../answer";
import { CUSTOMAPI_NAME_MAX_LENGTH } from "../constants";
import type { ValueDisplay, EntriesDisplay } from "../model";
import type { ValueView } from "../view";
import { hintOf, problemsOf } from "./checks";
import type { PatternRunner } from "./checks";
import { announce, el, markInvalid, newId, signButton, textField } from "./dom";
import type { Draft } from "./draft";
import type { FormatMemory } from "./presentations";
import type { CardPreview } from "./preview";

/** What the pane works with. */
export interface CardPaneDeps {
  readonly draft: () => Draft;
  readonly active: () => number;
  /** The sample, null without one. */
  readonly data: () => DataValue;
  readonly hasSample: () => boolean;
  /** @returns how many entries a list has in the answer when the sample holds only some, else null */
  readonly wholeOf: (value: DataValue | undefined, form: EntriesDisplay["form"]) => number | null;
  /** @returns the format of the sample, JSON without one */
  readonly format: () => "json" | "xml";
  /**
   * Take a changed draft.
   * @param redraw whether the pane has to be drawn anew
   */
  readonly change: (draft: Draft, redraw: boolean) => void;
  /**
   * Take a draft in which something is missing now, and offer to undo it.
   * @param name what was removed
   */
  readonly remove: (draft: Draft, name: string) => void;
  /** Take a draft with a list that is on the card once more, at this place: say so and offer to undo it. */
  readonly duplicated: (next: Draft, place: number) => void;
  /**
   * Whether a part of the pane has a number that cannot be used, which would be lost with it: then it gets the focus.
   * @param part the part
   */
  readonly mustStay: (part: ParentNode) => boolean;
  /** Runs the expressions, and knows those that take too long. */
  readonly patterns: PatternRunner;
  /** What is remembered about the formats of the numbers. */
  readonly formats: FormatMemory;
  /** The fields whose details are open, by their path. */
  readonly expanded: Set<string>;
  readonly redraw: () => void;
}

/** The type of a dragged row; it does not say from which list the row is. */
const DRAGGED = "text/x-capi-row";
/** The list of the row that is dragged; one is dragged at a time. */
let draggedGroup: string | null = null;

/** A part of the pane. */
export interface Part {
  readonly nodes: HTMLElement[];
  /** Writes the current values. */
  readonly show: (preview: CardPreview) => void;
  /** Writes the hints about the options, also without a sample. */
  readonly check: () => void;
}

/**
 * Write a value as the card would show it.
 * @param node where it goes
 * @param view the value, undefined when there is none
 */
export function writeValue(node: HTMLElement, view: ValueView | undefined): void {
  const dot = view?.dot ?? null;
  node.replaceChildren();
  if (dot !== null) node.append(el("i", { class: "capi-dot", attrs: { "data-tone": dot } }));
  if (view === undefined) return;
  node.append(view.text);
  node.dataset["level"] = view.level;
  node.title = view.text;
}

/** Where the hint about a value goes, and the part of the pane that has its controls. */
export interface HintPlace {
  readonly hint: HTMLElement;
  readonly controls: ParentNode;
  /** Whether the limits were typed for a format with another unit. */
  readonly hasOldLimits: boolean;
  readonly patterns: PatternRunner;
}

/**
 * The line for the hint about a value.
 * @returns the empty line
 */
export function hintLine(): HTMLElement {
  return el("p", { class: "capi-hint", attrs: { "aria-live": "polite", id: newId() } });
}

/**
 * Write what there is to say about a value (see {@link hintOf}) and mark the fields that are wrong.
 * @param place where the hint and the controls are
 * @param display the display, undefined when there is none
 * @param values the value of the sample, or those of the entries of a list
 * @param inList whether the value is part of a list
 * @param entries the values a calculated number is made of
 */
export function writeHint(
  place: HintPlace,
  display: ValueDisplay | undefined,
  values: readonly (DataValue | undefined)[],
  inList = false,
  entries = values,
): void {
  const { hint, controls, hasOldLimits, patterns } = place;
  const problems = display === undefined ? [] : problemsOf(display, inList);
  const inputs = [...controls.querySelectorAll<HTMLInputElement>("input[data-focus]")];
  const found = hintOf({
    display,
    values,
    inList,
    entries,
    hasOldLimits,
    patterns,
    isUnusable: inputs.some((input) => input.hasAttribute("data-unusable")),
    typed: inputs
      .filter(({ dataset, value }) => dataset["number"] !== undefined && dataset["number"] !== value)
      .map(({ value }) => value),
  });
  announce(hint, found === null ? "" : t(found.text, found.values));
  hint.hidden = found === null;
  hint.classList.toggle("is-error", found?.isWrong === true);
  const wrong = problems.flatMap((problem) => problem.controls);
  for (const input of inputs) {
    const key = input.dataset["focus"] ?? "";
    const isWrong = input.hasAttribute("data-unusable") || wrong.some((label) => key.endsWith(` ${label}`));
    markInvalid(input, isWrong);
    if (isWrong) input.setAttribute("aria-describedby", hint.id);
    else input.removeAttribute("aria-describedby");
  }
}

/**
 * The buttons that move a value: dragging needs a mouse, and the arrow keys a keyboard.
 * @param name the name of the value
 * @param focusKey finds a button again
 * @param index the place of the value
 * @param last the last place
 * @param onMove called with the new place
 * @returns the labelled buttons
 */
function orderControls(
  name: string,
  focusKey: string,
  index: number,
  last: number,
  onMove: (to: number) => void,
): HTMLElement {
  const up = signButton("↑", t("customapi.moveUp", { name }), () => onMove(index - 1), `${focusKey}up`);
  const down = signButton("↓", t("customapi.moveDown", { name }), () => onMove(index + 1), `${focusKey}down`);
  up.disabled = index === 0;
  down.disabled = index === last;
  return el(
    "div",
    { class: "field" },
    el("span", { class: "field-label", text: t("customapi.order") }),
    el("div", { class: "capi-order" }, up, down),
  );
}

/** What a row shows and does. */
export interface RowOptions {
  readonly deps: CardPaneDeps;
  /** Under which its options are remembered as open. */
  readonly key: string;
  /** The start of the keys that find a control again. */
  readonly focusKey: string;
  readonly label: string;
  /** What it is called when it has no name. */
  readonly path: string;
  readonly look: HTMLElement;
  readonly options: readonly HTMLElement[];
  /** More to say about the options, seen also when they are closed. */
  readonly notes?: readonly HTMLElement[];
  /** Its place and the last one. */
  readonly index: number;
  readonly last: number;
  /** Tells the rows of one list from those of another while one is dragged. */
  readonly group: string;
  readonly onName: (label: string) => void;
  readonly onMove: (from: number, to: number) => void;
  readonly onRemove: (name: string) => void;
}

/** A row and the places that are written again. */
export interface ValueRow {
  readonly row: HTMLElement;
  /** Its current value. */
  readonly now: HTMLElement;
  readonly hint: HTMLElement;
}

/**
 * Build a row.
 * @param options what it shows and does
 * @returns the row
 */
export function valueRow(options: RowOptions): ValueRow {
  const { deps, key, focusKey, label, index, last, onMove } = options;
  const details = [
    ...options.options,
    ...(last > 0 ? [orderControls(label, focusKey, index, last, (to) => onMove(index, to))] : []),
  ];
  const open = deps.expanded.has(key) && details.length > 0;

  const grip = signButton("⠿", t("customapi.move", { name: label }), () => undefined, `${focusKey}grip`);
  grip.classList.add("capi-grip");
  grip.draggable = true;
  grip.addEventListener("keydown", (event) => {
    const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (step === 0) return;
    event.preventDefault();
    onMove(index, index + step);
  });
  const now = el("span", { class: "capi-now" });
  const hint = hintLine();
  const name = textField({
    label: t("customapi.fieldName"),
    value: label,
    maxLength: CUSTOMAPI_NAME_MAX_LENGTH,
    placeholder: t("customapi.noName"),
    focusKey: `${focusKey}name`,
    onInput: (text) => options.onName(text.trim()),
  });
  name.title = t("customapi.noNameInfo");
  const row = el(
    "li",
    { class: "capi-field" },
    el(
      "div",
      { class: "capi-field-row" },
      grip,
      name,
      options.look,
      now,
      details.length === 0
        ? el("span")
        : signButton(
            open ? "▴" : "▾",
            t("customapi.moreOptions", { name: label }),
            () => {
              if (open && deps.mustStay(row)) return;
              if (open) deps.expanded.delete(key);
              else deps.expanded.add(key);
              deps.redraw();
            },
            `${focusKey}more`,
            open,
          ),
      signButton(
        "×",
        t("customapi.removeField", { name: label }),
        // Typing a name does not draw the row again, so the name is the one in the field.
        () => options.onRemove(name.value.trim() || options.path),
        `${focusKey}remove`,
      ),
    ),
    el("code", { class: "capi-path", text: options.path }),
    hint,
    ...(options.notes ?? []),
    open ? el("div", { class: "capi-details" }, ...details) : null,
  );
  grip.addEventListener("dragstart", (event) => {
    draggedGroup = options.group;
    event.dataTransfer?.setData(DRAGGED, String(index));
    event.dataTransfer?.setDragImage(row, 12, 16);
  });
  const isFromHere = (event: DragEvent): boolean =>
    draggedGroup === options.group && event.dataTransfer?.types.includes(DRAGGED) === true;
  row.addEventListener("dragover", (event) => {
    if (!isFromHere(event)) return;
    event.preventDefault();
    row.classList.add("is-drop-target");
  });
  row.addEventListener("dragleave", () => row.classList.remove("is-drop-target"));
  row.addEventListener("drop", (event) => {
    row.classList.remove("is-drop-target");
    if (!isFromHere(event)) return;
    event.preventDefault();
    onMove(Number(event.dataTransfer?.getData(DRAGGED)), index);
  });
  return { row, now, hint };
}
