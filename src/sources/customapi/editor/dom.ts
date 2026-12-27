/** The controls of the editor as DOM nodes. Every text goes through `textContent`, `value` or an attribute, never as HTML. */

import { setRichText } from "../../../renderer/i18n";
import type { MessageKey } from "../../../shared/i18n/messages";
import { t } from "../../../shared/i18n/translate";

/** What an element needs besides its children. */
interface Props {
  readonly class?: string;
  readonly text?: string;
  readonly attrs?: Readonly<Record<string, string>>;
}

/**
 * Create an element.
 * @param tag the tag name
 * @param props class, text and attributes
 * @param children the children, in order; null is skipped
 * @returns the element
 */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: (Node | null)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.class !== undefined) node.className = props.class;
  if (props.text !== undefined) node.textContent = props.text;
  for (const [name, value] of Object.entries(props.attrs ?? {})) node.setAttribute(name, value);
  node.append(...children.filter((child) => child !== null));
  return node;
}

let count = 0;

/**
 * An id for a control and its label.
 * @returns an id that is unique on the page
 */
export function newId(): string {
  count += 1;
  return `capi-${count}`;
}

/**
 * A button.
 * @param text the label
 * @param onClick what a click does
 * @param props more classes and attributes
 * @returns the button
 */
export function button(text: string, onClick: () => void, props: Props = {}): HTMLButtonElement {
  const node = el("button", { class: "btn-secondary", text, ...props });
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

/**
 * A small button with a sign instead of a text.
 * @param sign the sign
 * @param label what it does, for the tooltip and the screen reader
 * @param onClick what a click does
 * @param focusKey finds it again after the pane was drawn anew
 * @param isOpen for a button that opens and closes something: whether it is open
 * @returns the button
 */
export function signButton(
  sign: string,
  label: string,
  onClick: () => void,
  focusKey: string,
  isOpen?: boolean,
): HTMLButtonElement {
  const attrs = { "aria-label": label, title: label, "data-focus": focusKey };
  return button(sign, onClick, {
    class: "capi-sign",
    text: sign,
    attrs: isOpen === undefined ? attrs : { ...attrs, "aria-expanded": String(isOpen) },
  });
}

/**
 * Write a text that a screen reader announces: only when it is another one, else it would be read again.
 * @param node where it goes
 * @param text the text
 */
export function announce(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

/** A text field. */
export interface TextOptions {
  readonly value: string;
  readonly maxLength: number;
  readonly label: string;
  /** Finds the field again after the pane was drawn anew. */
  readonly focusKey: string;
  readonly placeholder?: string;
  readonly type?: "text" | "password";
  /**
   * Called with every change.
   * @returns false when the text cannot be used; the field is marked and the draft keeps the value from before
   */
  readonly onInput: (value: string) => boolean | void;
}

/**
 * A text field. It carries its own label for the screen reader; {@link labelled} adds the visible one.
 * @param options the value, the limit and what a change does
 * @returns the field
 */
export function textField(options: TextOptions): HTMLInputElement {
  const input = el("input", {
    attrs: {
      type: options.type ?? "text",
      maxlength: String(options.maxLength),
      autocomplete: "off",
      autocapitalize: "none",
      spellcheck: "false",
      "aria-label": options.label,
      "data-focus": options.focusKey,
    },
  });
  input.placeholder = options.placeholder ?? "";
  input.value = options.value;
  input.addEventListener("input", () => {
    // First, because the change itself may mark the field: its number can contradict another one.
    markInvalid(input, false);
    input.removeAttribute("data-unusable");
    if (options.onInput(input.value) !== false) return;
    input.setAttribute("data-unusable", "");
    markInvalid(input, true);
  });
  return input;
}

/**
 * Mark a field as wrong or right.
 * @param input the field
 * @param wrong whether its text cannot be used
 */
export function markInvalid(input: HTMLElement, wrong: boolean): void {
  if (wrong) input.setAttribute("aria-invalid", "true");
  else input.removeAttribute("aria-invalid");
}

/** An entry of a dropdown. */
export interface Choice<T extends string = string> {
  readonly value: T;
  readonly text: string;
}

/** The entries of a dropdown, in groups when they have a label. */
export type ChoiceGroups<T extends string> = readonly {
  readonly label?: string;
  readonly choices: readonly Choice<T>[];
}[];

/**
 * A dropdown.
 * @param label its name for the screen reader
 * @param groups the entries
 * @param value the picked entry
 * @param onChange called with the new entry
 * @param focusKey finds it again after the pane was drawn anew
 * @returns the dropdown
 */
export function dropdown<T extends string>(
  label: string,
  groups: ChoiceGroups<T>,
  value: T,
  onChange: (value: T) => void,
  focusKey: string,
): HTMLSelectElement {
  const select = el("select", { attrs: { "aria-label": label, "data-focus": focusKey } });
  for (const group of groups) {
    const options = group.choices.map((choice) =>
      el("option", { text: choice.text, attrs: { value: choice.value } }),
    );
    if (group.label === undefined) select.append(...options);
    else select.append(el("optgroup", { attrs: { label: group.label } }, ...options));
  }
  select.value = value;
  select.addEventListener("change", () => {
    const picked = groups.flatMap(({ choices }) => choices).find((choice) => choice.value === select.value);
    if (picked) onChange(picked.value);
  });
  return select;
}

/**
 * Put a label above a control, with an "i" button when there is more to say.
 * @param label the label
 * @param control the control
 * @param info the text behind the "i" button
 * @returns both
 */
export function labelled(label: string, control: HTMLElement, info: readonly MessageKey[] = []): HTMLElement {
  control.id = newId();
  const text = el("label", { class: "field-label", text: label, attrs: { for: control.id } });
  if (info.length === 0) return el("div", { class: "field" }, text, control);
  const panel = el("div", { class: "info-panel", attrs: { id: newId(), role: "note", popover: "" } });
  for (const key of info) {
    const paragraph = el("p");
    setRichText(paragraph, t(key));
    panel.append(paragraph);
  }
  const open = el("button", {
    class: "info-btn",
    text: "i",
    attrs: {
      type: "button",
      "aria-expanded": "false",
      "aria-controls": panel.id,
      "aria-label": t("customapi.moreAbout", { label }),
    },
  });
  open.popoverTargetElement = panel;
  panel.addEventListener("toggle", (event) => {
    open.setAttribute("aria-expanded", String((event as ToggleEvent).newState === "open"));
  });
  return el("div", { class: "field" }, el("div", { class: "label-row" }, text, open), panel, control);
}

/**
 * A dropdown with its label above it.
 * @param label the label, also for the screen reader
 * @param groups the entries
 * @param value the picked entry
 * @param onChange called with the new entry
 * @param focusKey finds it again after the pane was drawn anew
 * @returns both
 */
export function labelledDropdown<T extends string>(
  label: string,
  groups: ChoiceGroups<T>,
  value: T,
  onChange: (value: T) => void,
  focusKey: string,
): HTMLElement {
  return labelled(label, dropdown(label, groups, value, onChange, focusKey));
}

/**
 * A text field with its label above it.
 * @param options the field; its label is the visible one as well
 * @param info the text behind the "i" button
 * @returns both
 */
export function labelledText(options: TextOptions, info: readonly MessageKey[] = []): HTMLElement {
  return labelled(options.label, textField(options), info);
}

/**
 * Draw a part of the editor anew. The focus goes back to the control that had it, or to the one that took its place;
 * a number that cannot be used stays in its field, still marked. The field that is being typed in keeps its text as
 * typed: the draft has it without the spaces around it, and "1." as 1.
 * @param host the part
 * @param nodes its new content
 */
export function redraw(host: HTMLElement, nodes: readonly Node[]): void {
  const controls = (): HTMLElement[] => [...host.querySelectorAll<HTMLElement>("[data-focus]")];
  const before = controls();
  const place = before.findIndex((each) => each === document.activeElement);
  const focused = before[place];
  const key = focused?.dataset["focus"];
  const typed =
    focused instanceof HTMLInputElement
      ? { text: focused.value, start: focused.selectionStart, end: focused.selectionEnd }
      : null;
  const unusable = [...host.querySelectorAll<HTMLInputElement>("input[data-unusable]")];
  const scroll = host.scrollTop;
  host.replaceChildren(...nodes);
  host.scrollTop = scroll;
  const after = controls();
  const find = (name: string | undefined): HTMLElement | undefined =>
    after.find((each) => each.dataset["focus"] === name);
  for (const input of unusable) {
    const again = find(input.dataset["focus"]);
    if (!(again instanceof HTMLInputElement)) continue;
    again.value = input.value;
    again.setAttribute("data-unusable", "");
    markInvalid(again, true);
  }
  if (key === undefined) return;
  const next = find(key) ?? after[Math.min(place, after.length - 1)];
  // A value that was moved to the end cannot go on: the button for the other way takes over.
  const other = next?.matches(":disabled")
    ? next.parentElement?.querySelector<HTMLElement>("[data-focus]:enabled")
    : null;
  (other ?? next)?.focus({ preventScroll: true });
  if (typed === null || !(next instanceof HTMLInputElement) || next.dataset["focus"] !== key) return;
  next.value = typed.text;
  next.setSelectionRange(typed.start, typed.end);
}
