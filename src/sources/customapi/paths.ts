/** Finds the values of the answer that the fields of a card name. */

import { isDataObject } from "./answer";
import type { DataValue } from "./answer";
import type { Path, PathStep } from "./model";

/**
 * A single value (no list, no object) as the text it is compared by.
 * @param value the value
 * @returns the text, null for anything else
 */
export function scalarText(value: DataValue | undefined): string | null {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean"
    ? String(value)
    : null;
}

/**
 * The entries of a list. A single value counts as a list of one: XML has no other way to write it, and some APIs do the
 * same in JSON.
 * @param value the value
 * @returns the entries, null when there is no value at all
 */
export function entriesOf(value: DataValue | undefined): readonly DataValue[] | null {
  if (value === undefined) return null;
  if (value === null || value === "") return [];
  return Array.isArray(value) ? value : [value];
}

/**
 * Whether a value is what XML has for an element without children and text: how an empty list looks.
 * @param value the value
 * @returns true for an empty text and an object of attributes only
 */
export function isEmptyElement(value: DataValue | undefined): boolean {
  if (value === "") return true;
  if (!isDataObject(value)) return false;
  const names = Object.keys(value);
  return names.length > 0 && names.every((name) => name.startsWith("@"));
}

/**
 * Take one step.
 * @param value where the step starts
 * @param step the step
 * @returns the value it leads to, undefined when there is none
 */
function take(value: DataValue | undefined, step: PathStep): DataValue | undefined {
  if (step.step === "key") {
    // An element that was there once when the path was picked is a list now.
    if (Array.isArray(value)) return take(value[0], step);
    if (isDataObject(value) && Object.hasOwn(value, step.key)) return value[step.key];
    return !step.key.startsWith("@") && isEmptyElement(value) ? "" : undefined;
  }
  const entries = entriesOf(value) ?? [];
  if (step.step === "index") return entries[step.index];
  return entries.find(
    (entry) =>
      isDataObject(entry) && Object.hasOwn(entry, step.key) && scalarText(entry[step.key]) === step.value,
  );
}

/**
 * Follow a path.
 * @param data where the path starts
 * @param path the path
 * @returns the value, undefined when the answer does not have it
 */
export function valueAt(data: DataValue, path: Path): DataValue | undefined {
  return path.reduce<DataValue | undefined>(take, data);
}
