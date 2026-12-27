/**
 * The controls of the forms, in the markup of the Windows app (`src/renderer/index.html`), so that the style sheet of the
 * app dresses them: a field with its label and "i" button, a text input, a colour slider with its swatch, a switch, a
 * dropdown and a pair of badge boxes. Each returns its node and, where the form needs it, a way to show an error text.
 * Thin DOM code: the rules live in `check.ts` of the sources and in `view.ts`, which are tested.
 */

import { mountBadgeList } from "../../renderer/controls/badgeList";
import { appPalette } from "../../shared/appearance/appTheme";
import { HUE_STEPS } from "../../shared/appearance/hue";
import { el, uid } from "./dom";
import { infoParts, type InfoSpec } from "./info";

/** A control with its error line. */
export interface Control {
  readonly root: HTMLElement;
  /**
   * Show or clear the error text.
   * @param text the text, or null to clear it
   */
  readonly setError: (text: string | null) => void;
}

/**
 * The label of a field, with the "i" button behind it when there is a text.
 * @param label the label text
 * @param forId the id of the control it labels (null for a group)
 * @param info the text behind the button
 * @returns the row and the popover to put below it
 */
export function labelRow(
  label: string,
  forId: string | null,
  info?: InfoSpec,
): { readonly row: HTMLElement; readonly panel: HTMLElement | null } {
  const text =
    forId === null
      ? el("span", { class: "field-label", text: label })
      : el("label", { class: "field-label", text: label, attrs: { for: forId } });
  if (info === undefined) return { row: el("div", { class: "label-row" }, text), panel: null };
  const parts = infoParts(info);
  return { row: el("div", { class: "label-row" }, text, parts.button), panel: parts.panel };
}

/**
 * Wrap a control with its label, its "i" button and an error line.
 * @param label the label text
 * @param input the control (it gets the id)
 * @param info the text behind the "i" button
 * @returns the wrapper and the setter of the error
 */
function labelled(label: string, input: HTMLElement, info?: InfoSpec): Control {
  const id = uid("f");
  input.id = id;
  const error = el("p", {
    class: "form-status form-status-error",
    attrs: { id: `${id}-error`, role: "alert" },
  });
  input.setAttribute("aria-describedby", error.id);
  const { row, panel } = labelRow(label, id, info);
  return {
    root: el("div", { class: "field" }, row, panel, input, error),
    setError: (text) => {
      error.textContent = text ?? "";
      if (text === null) input.removeAttribute("aria-invalid");
      else input.setAttribute("aria-invalid", "true");
    },
  };
}

/** A text field. */
export interface TextControl extends Control {
  readonly input: HTMLInputElement;
}

/**
 * A text input. Never `type="number"`: a port is text, checked by the form.
 * @param label the label
 * @param options value, limit, placeholder, kind, the keyboard on a phone, the text behind the "i" button and the callback
 * @returns the control
 */
export function textInput(
  label: string,
  options: {
    value: string;
    maxLength: number;
    placeholder?: string;
    secret?: boolean;
    inputMode?: "numeric" | "decimal";
    info?: InfoSpec;
    onInput: (value: string) => void;
  },
): TextControl {
  const input = el("input", {
    attrs: {
      type: options.secret === true ? "password" : "text",
      maxlength: String(options.maxLength),
      autocomplete: "off",
      autocapitalize: "none",
      spellcheck: "false",
      ...(options.inputMode === undefined ? {} : { inputmode: options.inputMode }),
      ...(options.placeholder === undefined ? {} : { placeholder: options.placeholder }),
    },
  });
  input.value = options.value;
  input.addEventListener("input", () => options.onInput(input.value));
  return { ...labelled(label, input, options.info), input };
}

/**
 * The colour of a swatch for a slider position.
 * @param step the position, 0 to 255
 * @param secondary whether it is a secondary colour
 * @returns a CSS colour
 */
export function swatchColor(step: number, secondary: boolean): string {
  const palette = appPalette({ primary: step, secondary: step });
  return secondary ? palette["--secondary"] : palette["--primary"];
}

/** A colour slider. */
export interface HueControl extends Control {
  /**
   * Lock the slider or release it, and move it to a position. A locked slider cannot be moved: it shows the colour it
   * follows (the app colours) instead of the user's own.
   * @param locked whether it is locked
   * @param shown the position to show
   */
  readonly setLocked: (locked: boolean, shown: number) => void;
}

/**
 * A colour slider over the 256 positions of the app, with the swatch of the colour it picks.
 * @param label the label
 * @param step the position, 0 to 255
 * @param secondary whether it picks a secondary colour (the swatch shows the secondary accent of the app palette)
 * @param onChange called with the new position when the user lets go
 * @param info the text behind the "i" button
 * @returns the control
 */
export function hueSlider(
  label: string,
  step: number,
  secondary: boolean,
  onChange: (step: number) => void,
  info?: InfoSpec,
): HueControl {
  const input = el("input", {
    class: "hue-range",
    attrs: { type: "range", min: "0", max: String(HUE_STEPS - 1), step: "1" },
  });
  const swatch = el("span", { class: "hue-swatch", attrs: { "aria-hidden": "true" } });
  const paint = (): void => {
    swatch.style.background = swatchColor(Number(input.value), secondary);
  };
  input.value = String(step);
  paint();
  input.addEventListener("input", paint);
  input.addEventListener("change", () => onChange(Number(input.value)));
  const id = uid("f");
  input.id = id;
  const { row, panel } = labelRow(label, id, info);
  return {
    root: el("div", { class: "field" }, row, panel, el("div", { class: "hue-row" }, input, swatch)),
    setError: () => undefined,
    setLocked: (locked, shown) => {
      input.disabled = locked;
      input.value = String(shown);
      paint();
    },
  };
}

/**
 * A switch (a checkbox in the look of the app).
 * @param label the label
 * @param checked the start value
 * @param onChange called with the new value
 * @returns the node
 */
export function checkbox(label: string, checked: boolean, onChange: (value: boolean) => void): HTMLElement {
  const id = uid("f");
  const input = el("input", { attrs: { type: "checkbox", role: "switch", id } });
  input.checked = checked;
  input.addEventListener("change", () => onChange(input.checked));
  return el("div", { class: "gallery-inline" }, input, el("label", { text: label, attrs: { for: id } }));
}

/**
 * A dropdown.
 * @param label the label
 * @param options the entries
 * @param current the value that is selected
 * @param onChange called with the value of the chosen entry
 * @returns the control
 */
export function dropdown<V extends string | number>(
  label: string,
  options: readonly { value: V; text: string }[],
  current: V,
  onChange: (value: V) => void,
): Control & { readonly select: HTMLSelectElement } {
  const select = el("select");
  for (const option of options) {
    const entry = el("option", { text: option.text, attrs: { value: String(option.value) } });
    entry.selected = option.value === current;
    select.append(entry);
  }
  select.addEventListener("change", () => {
    const chosen = options[select.selectedIndex];
    if (chosen !== undefined) onChange(chosen.value);
  });
  return { ...labelled(label, select), select };
}

/** What a pair of badge boxes needs. */
export interface BadgeBoxes<T extends string> {
  /** The caption above the boxes. */
  readonly label: string;
  /** The text behind the "i" button. */
  readonly info?: InfoSpec;
  /** The accessible name of the box with every badge. */
  readonly poolLabel: string;
  /** Every item that has a badge, in the order of the lower box. */
  readonly items: readonly T[];
  /** The text of the empty upper box. */
  readonly emptyText: string;
  /** The text of an item's badge. */
  readonly itemLabel: (item: T) => string;
  /** The accessible name of an item's remove button. */
  readonly removeLabel: (item: T) => string;
  readonly min: number;
  readonly max: number;
  /** The start list. */
  readonly order: readonly T[];
  /** Called with the new list after every change. */
  readonly onChange: (order: T[]) => void;
}

/**
 * The two badge boxes of the Windows app: the chosen items in order on top, every item below. Items are moved by drag
 * and drop, or with the keyboard (click or Enter adds, Delete removes, Alt + arrow keys reorder).
 * @param options the items, the limits and the texts
 * @returns the node
 */
export function badgeBoxes<T extends string>(options: BadgeBoxes<T>): HTMLElement {
  let order = [...options.order];
  const labelId = uid("badges");
  const zone = el("div", { class: "badge-zone", attrs: { role: "list", "aria-labelledby": labelId } });
  const pool = el("div", {
    class: "badge-zone badge-zone--pool",
    attrs: { role: "group", "aria-label": options.poolLabel },
  });
  const { row, panel } = labelRow(options.label, null, options.info);
  row.firstElementChild?.setAttribute("id", labelId);
  mountBadgeList<T>({
    orderZone: zone,
    pool,
    items: () => options.items,
    parse: (value) => options.items.find((item) => item === value) ?? null,
    label: options.itemLabel,
    removeLabel: options.removeLabel,
    emptyText: options.emptyText,
    min: options.min,
    max: options.max,
    getOrder: () => order,
    onChange: (next) => {
      order = next;
      options.onChange([...next]);
    },
  });
  return el("div", { class: "field" }, row, panel, zone, pool);
}

/**
 * A status line that tells what a search or a check is doing.
 * @returns the node and a setter for its text
 */
export function statusLine(): { root: HTMLElement; say: (text: string) => void } {
  const root = el("p", { class: "form-status", attrs: { role: "status" } });
  return {
    root,
    say: (text) => {
      root.textContent = text;
    },
  };
}

/**
 * Call a function when Enter is pressed in a field, instead of sending the form.
 * @param input the field
 * @param action what Enter does
 */
export function onEnter(input: HTMLInputElement, action: () => void): void {
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    action();
  });
}
