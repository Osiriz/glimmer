/** The wishes for the layout: how large a value is, how wide a section, and how many columns there are. */

import { t } from "../../../shared/i18n/translate";
import { NUMBER_LOOKS } from "../constants";
import type { BoardColumns, Field, FieldSize } from "../model";
import { announce, dropdown, el, labelled, newId } from "./dom";
import type { Choice } from "./dom";

/** A dropdown for a wish, and what is said when the display has no room for it. */
export interface WishControl {
  readonly node: HTMLElement;
  readonly note: HTMLElement;
  /** @param isRefused whether the wish was withdrawn */
  readonly show: (isRefused: boolean) => void;
}

/**
 * A dropdown for a wish.
 * @param label its label
 * @param choices the wishes, the first one for none
 * @param value the wish of now
 * @param onChange called with the new wish
 * @param focusKey finds it again after the pane was drawn anew
 * @returns the control
 */
function wishControl<T extends string>(
  label: string,
  choices: readonly Choice<T>[],
  value: T,
  onChange: (value: T) => void,
  focusKey: string,
): WishControl {
  const select = dropdown(label, [{ choices }], value, onChange, focusKey);
  const note = el("p", { class: "capi-hint", attrs: { "aria-live": "polite", id: newId() } });
  note.hidden = true;
  return {
    node: labelled(label, select),
    note,
    show: (isRefused) => {
      const wish = select.selectedOptions[0]?.text ?? "";
      announce(note, isRefused ? t("customapi.wishRefused", { wish }) : "");
      note.hidden = !isRefused;
      if (isRefused) select.setAttribute("aria-describedby", note.id);
      else select.removeAttribute("aria-describedby");
    },
  };
}

/**
 * Whether the size of a value can be chosen.
 * @param display the display of the value
 * @returns false for a list, for a ring, which holds its number, and for a dot without a text
 */
function hasSize(display: Field["display"]): boolean {
  if (display.kind === "number") return NUMBER_LOOKS[display.show].hasSize;
  if (display.kind === "colors") return display.withText === true;
  return display.kind !== "entries" && display.kind !== "boolean";
}

/**
 * The size of a value.
 * @param field the value
 * @param onChange called with the size, undefined for the usual one
 * @param focusKey finds it again
 * @returns the control, null for a value without a choice
 */
export function sizeControl(
  field: Field,
  onChange: (size: FieldSize | undefined) => void,
  focusKey: string,
): WishControl | null {
  if (!hasSize(field.display)) return null;
  const choices = [
    { value: "", text: t("customapi.auto") },
    { value: "large", text: t("customapi.sizeLarge") },
    { value: "small", text: t("customapi.sizeSmall") },
  ] as const;
  const pick = (size: "" | FieldSize): void => onChange(size === "" ? undefined : size);
  return wishControl(t("customapi.size"), choices, field.size ?? "", pick, focusKey);
}

/**
 * The width of a section.
 * @param isWide whether it goes over the whole display
 * @param onChange called with the new choice, undefined for the usual width
 * @param focusKey finds it again
 * @returns the control
 */
export function widthControl(
  isWide: boolean,
  onChange: (wide: true | undefined) => void,
  focusKey: string,
): WishControl {
  const choices = [
    { value: "", text: t("customapi.auto") },
    { value: "wide", text: t("customapi.widthFull") },
  ] as const;
  const pick = (choice: "" | "wide"): void => onChange(choice === "wide" ? true : undefined);
  return wishControl(t("customapi.width"), choices, isWide ? "wide" : "", pick, focusKey);
}

/**
 * The number of columns the sections stand in.
 * @param columns the number of now, undefined for the usual one
 * @param onChange called with the new number
 * @returns the control
 */
export function columnsControl(
  columns: BoardColumns | undefined,
  onChange: (columns: BoardColumns | undefined) => void,
): WishControl {
  const choices = [
    { value: "", text: t("customapi.auto") },
    { value: "1", text: t("customapi.columnsOne") },
    { value: "2", text: t("customapi.columnsTwo") },
  ] as const;
  const values = { "": undefined, 1: 1, 2: 2 } as const;
  const now = columns === undefined ? "" : (String(columns) as "1" | "2");
  return wishControl(t("customapi.columns"), choices, now, (choice) => onChange(values[choice]), "columns");
}
