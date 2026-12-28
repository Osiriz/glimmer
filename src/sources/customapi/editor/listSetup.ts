/**
 * What a click on a value of the sample makes of it, and what the options of a list offer. Everything offered comes from
 * the attributes of the entries in the sample and their types: the editor knows no API.
 */

import { isDataObject } from "../answer";
import type { DataValue } from "../answer";
import { entriesIn, formOf } from "../entries";
import { CUSTOMAPI_MAX_COLUMNS, PLAIN_ENTRIES } from "../constants";
import type { MessageKey } from "../../../shared/i18n/messages";
import type { Column, EntriesDisplay, Field, Filter, Path, ValueDisplay } from "../model";
import { scalarText, valueAt } from "../paths";
import { detectDisplay, numberOf } from "../values";
import { thousandsIn, typedNumber } from "./presentations";
import { identitiesOf, labelOf, lastName, pathText, typeOf } from "./sampleTree";
import type { RowType, TreeRow } from "./sampleTree";

/** How many attributes a new list shows beside its names. */
const FIRST_COLUMNS = 3;
/** How many values of the sample are suggested for a condition. */
const MAX_SUGGESTIONS = 50;

/** A value the entries of a list have. */
export interface Attribute {
  /** Starts at the entry; empty for the entry itself. */
  readonly path: Path;
  readonly type: RowType;
  /** The first value in the sample that is there. */
  readonly value: DataValue;
}

/**
 * The attributes of the entries of a list.
 * @param entries the entries of the sample
 * @returns the attributes in the order of the answer
 */
export function attributesOf(entries: readonly DataValue[]): readonly Attribute[] {
  const found = new Map<string, { path: Path; value: DataValue }>();
  const visit = (value: DataValue, path: Path): void => {
    if (isDataObject(value)) {
      for (const [key, inside] of Object.entries(value)) visit(inside, [...path, { step: "key", key }]);
      return;
    }
    const key = JSON.stringify(path);
    const known = found.get(key);
    // An entry may not have the value; the first one that has it tells its type.
    if (known === undefined || known.value === null || known.value === "") found.set(key, { path, value });
  };
  for (const entry of entries) visit(entry, []);
  return [...found.values()].map((each) => ({ ...each, type: typeOf(lastName(each.path), each.value) }));
}

/**
 * How an attribute starts on the card. What a yes means is not known, so it is neither good nor bad.
 * @param attribute the attribute
 * @returns its display
 */
function displayOf(attribute: Attribute): ValueDisplay {
  const { path, value } = attribute;
  // An attribute is never an object.
  const display = detectDisplay(lastName(path), value) as ValueDisplay;
  return display.kind === "boolean" ? { kind: "boolean", meaning: "neutral" } : display;
}

/**
 * An attribute as a column.
 * @param attribute the attribute
 * @returns the column
 */
export function columnOf(attribute: Attribute): Column {
  return { label: labelOf(attribute.path), path: attribute.path, display: displayOf(attribute) };
}

/**
 * Pick the attributes a list starts with, as long as none is picked: a text that names each entry, and the first others.
 * Of several texts that do, a usual name such as `name` or `title` comes first. This is only the start: the user can
 * pick any other one.
 * @param display the display of the list
 * @param entries the entries of the sample
 * @returns the display
 */
export function withAttributes(display: EntriesDisplay, entries: readonly DataValue[]): EntriesDisplay {
  if (display.columns.length > 0 || display.name.path.length > 0) return display;
  const single = attributesOf(entries).filter(({ type }) => type !== "list");
  const naming = identitiesOf(entries).map((name) =>
    single.find(({ path }) => path.length === 1 && lastName(path) === name),
  );
  const name =
    naming.find((each) => each?.type === "text") ??
    single.find(({ type }) => type === "text") ??
    naming[0] ??
    single[0];
  if (name === undefined) return display;
  return {
    ...display,
    name: { path: name.path, display: name.type === "time" ? displayOf(name) : { kind: "text" } },
    columns: single
      .filter((each) => each !== name)
      .slice(0, FIRST_COLUMNS)
      .map(columnOf),
  };
}

/**
 * Make sure that a list drawn as columns has a number to draw.
 * @param display the list
 * @param entries its entries in the sample
 * @returns the display, with the first number among the attributes when none is picked
 */
export function withNumber(display: EntriesDisplay, entries: readonly DataValue[]): EntriesDisplay {
  const { show, columns } = display;
  if (show !== "chart" || columns.some((column) => column.display.kind === "number")) return display;
  const number = numericAttributes(unusedAttributes(attributesOf(entries), display))[0];
  if (number === undefined || columns.length >= CUSTOMAPI_MAX_COLUMNS) return display;
  return { ...display, columns: [...columns, columnOf(number)] };
}

/**
 * What the entries of a new list are made of.
 * @param value the value of the sample
 * @param format the format of the answer: in XML, a list with one element looks like an object
 * @returns the form, null for a value without entries
 */
function firstForm(value: DataValue, format: "json" | "xml"): EntriesDisplay["form"] | null {
  const form = formOf(value);
  if (format === "json" || !isDataObject(value)) return form;
  // Texts with attributes are the values of an entry, not entries that are built alike.
  const hasTexts = Object.values(value).some((each) => isDataObject(each) && Object.hasOwn(each, "#text"));
  return hasTexts ? "list" : (form ?? "list");
}

/**
 * What the entries of a list can be made of. In XML the sample does not always tell.
 * @param value the list in the sample
 * @param format the format of the answer
 * @param form the picked form
 * @returns the forms to choose from, only the picked one when there is no choice
 */
export function formChoices(
  value: DataValue | undefined,
  format: "json" | "xml",
  form: EntriesDisplay["form"],
): readonly EntriesDisplay["form"][] {
  if (!Array.isArray(value) && !isDataObject(value)) return [form];
  const found = formOf(value);
  const possible = [...(format === "xml" ? ["list" as const] : []), ...(found === null ? [] : [found]), form];
  return [...new Set(possible)];
}

/**
 * Make the entries of a list of something else. They have other attributes then, so these are picked anew.
 * @param display the display of the list
 * @param form the new form
 * @param value the list in the sample
 * @returns the display
 */
export function withForm(
  display: EntriesDisplay,
  form: EntriesDisplay["form"],
  value: DataValue | undefined,
): EntriesDisplay {
  const { show, number } = display;
  const entries = entriesIn(value, form) ?? [];
  return withNumber(withAttributes({ ...PLAIN_ENTRIES, show, number, form }, entries), entries);
}

/**
 * A field for a value of the sample.
 * @param row its row
 * @param format the format of the answer: in XML, a list with one element looks like an object
 * @returns the field; null for an object without entries, which has no value of its own
 */
export function fieldOf(row: TreeRow, format: "json" | "xml"): Field | null {
  const label = labelOf(row.path);
  const form = firstForm(row.value, format);
  if (form !== null) {
    const list: EntriesDisplay = { ...PLAIN_ENTRIES, form, show: "table" };
    // A value that is there has entries, if only none.
    const entries = entriesIn(row.value, form) as readonly DataValue[];
    return { label, path: row.path, display: withAttributes(list, entries) };
  }
  const display = detectDisplay(lastName(row.path), row.value);
  return display && { label, path: row.path, display };
}

/**
 * Whether a row of the sample can be put on a card.
 * @param row the row
 * @param format the format of the answer
 * @returns false for an object without entries
 */
export function canAdd(row: TreeRow, format: "json" | "xml"): boolean {
  return row.type !== "object" || format === "xml" || formOf(row.value) !== null;
}

/**
 * How an attribute reads in the editor.
 * @param path its path
 * @param form what the entries are made of
 * @returns for example "sensor.temp"; empty for the entry itself
 */
export function attributeName(path: Path, form: EntriesDisplay["form"]): string {
  // The object around the values is of our making.
  const inside = form === "map" && path.length > 1 ? path.slice(1) : path;
  return pathText(inside);
}

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * The attribute of a path.
 * @param attributes the attributes of the sample
 * @param path the path
 * @returns the attribute, undefined when the sample does not have it
 */
export function attributeAt(attributes: readonly Attribute[], path: Path): Attribute | undefined {
  return attributes.find((each) => sameJson(each.path, path));
}

/**
 * The attributes a dropdown offers.
 * @param attributes the attributes that suit it
 * @param path the picked one, null for none
 * @returns their paths, before them the picked one when it is not among them
 */
export function pathChoices(attributes: readonly Attribute[], path: Path | null): readonly Path[] {
  const paths = attributes.map((each) => each.path);
  return path === null || attributeAt(attributes, path) !== undefined ? paths : [path, ...paths];
}

/**
 * The attributes that can still become a column.
 * @param attributes the attributes of the sample
 * @param display the display of the list
 * @returns those that are neither the name nor a column; none when there is no room for another one
 */
export function unusedAttributes(
  attributes: readonly Attribute[],
  display: EntriesDisplay,
): readonly Attribute[] {
  if (display.columns.length >= CUSTOMAPI_MAX_COLUMNS) return [];
  const used = [display.name.path, ...display.columns.map(({ path }) => path)];
  return attributes.filter(({ path }) => !used.some((each) => sameJson(each, path)));
}

/**
 * The attributes a number can be calculated from.
 * @param attributes the attributes of the sample
 * @returns those that are numbers, also as a text with a unit
 */
export function numericAttributes(attributes: readonly Attribute[]): readonly Attribute[] {
  return attributes.filter(({ type, value }) => type !== "time" && numberOf(value) !== null);
}

/** The conditions by the type of the attribute, in the order of the dropdown. */
const OPS: Readonly<Record<RowType, readonly Filter["op"][]>> = {
  number: ["above", "below", "equal", "unequal", "present", "missing"],
  boolean: ["yes", "no", "present", "missing"],
  text: ["is", "isNot", "contains", "present", "missing"],
  time: ["future", "past", "next", "last", "present", "missing"],
  list: ["present", "missing"],
  none: ["is", "isNot", "contains", "present", "missing"],
  object: ["present", "missing"],
};

/**
 * What a condition needs besides the attribute.
 * @param op the condition
 * @returns a number, a text, a number of hours or nothing
 */
export function operandOf(op: Filter["op"]): "number" | "text" | "hours" | null {
  switch (op) {
    case "above":
    case "below":
    case "equal":
    case "unequal":
      return "number";
    case "is":
    case "isNot":
    case "contains":
      return "text";
    case "last":
    case "next":
      return "hours";
    default:
      return null;
  }
}

/**
 * The conditions a dropdown offers.
 * @param attribute the attribute, undefined when the sample does not have it
 * @param op the picked condition
 * @returns the conditions that suit the type, before them the picked one when it is not among them
 */
export function opChoices(attribute: Attribute | undefined, op: Filter["op"]): readonly Filter["op"][] {
  const ops = OPS[attribute?.type ?? "none"];
  return ops.includes(op) ? ops : [op, ...ops];
}

/**
 * A condition for an attribute.
 * @param attribute the attribute
 * @returns the first condition of its type, not complete yet when it needs a value
 */
export function filterOf(attribute: Attribute): Filter {
  return { path: attribute.path, op: OPS[attribute.type][0] as Filter["op"], value: "" };
}

/**
 * The values an attribute has in the sample, to pick one for a condition.
 * @param entries the entries of the sample
 * @param path the attribute
 * @returns the different ones, in order
 */
export function suggestionsFor(entries: readonly DataValue[], path: Path): readonly string[] {
  const texts = entries.map((entry) => scalarText(valueAt(entry, path)) ?? "").filter((text) => text !== "");
  return [...new Set(texts)]
    .toSorted((a, b) => a.localeCompare(b, "en", { numeric: true }))
    .slice(0, MAX_SUGGESTIONS);
}

/**
 * Calculate the number of a list in another way.
 * @param display the display of the list
 * @param fn the calculation
 * @param attributes the attributes of the sample
 * @returns the display; a calculation other than the count starts with the first number of an entry
 */
export function withCalculation(
  display: EntriesDisplay,
  fn: EntriesDisplay["fn"],
  attributes: readonly Attribute[],
): EntriesDisplay {
  if (fn === "count" || display.of.length > 0) return { ...display, fn };
  return { ...display, fn, of: numericAttributes(attributes)[0]?.path ?? [] };
}

/**
 * Let a condition look at another attribute.
 * @param filter the condition
 * @param next the picked attribute
 * @returns the condition with an empty value; the first one of the new type when the old one does not suit it
 */
export function withFilterAttribute(filter: Filter, next: Attribute): Filter {
  return OPS[next.type].includes(filter.op) ? { ...filter, path: next.path, value: "" } : filterOf(next);
}

/** What there is to say about the value of a condition. */
export interface OperandHint {
  readonly text: MessageKey;
  readonly values: Readonly<Record<string, number>>;
  /** Whether the value cannot be used. */
  readonly isWrong: boolean;
}

/**
 * What there is to say about the typed value of a condition.
 * @param operand what the condition needs
 * @param typed the text
 * @returns that it cannot be used, that the condition does nothing without one, or how it was read; null for nothing
 */
export function operandHint(operand: ReturnType<typeof operandOf>, typed: string): OperandHint | null {
  if (operand === null) return null;
  if (typed.trim() === "") return { text: "customapi.filterIdle", values: {}, isWrong: false };
  if (operand === "text") return null;
  const number = typedNumber(typed);
  if (typeof number !== "number") return { text: "customapi.numberInvalid", values: {}, isWrong: true };
  // The direction is in the condition: no entry could meet it.
  if (operand === "hours" && number <= 0) {
    return { text: "customapi.hoursInvalid", values: {}, isWrong: true };
  }
  const unclear = thousandsIn(typed);
  return unclear && { text: "customapi.numberRead", values: { ...unclear }, isWrong: false };
}

/**
 * Give a condition another comparison.
 * @param filter the condition
 * @param op the picked comparison
 * @returns the condition; its value stays only when the new comparison needs the same kind of value
 */
export function withFilterOp(filter: Filter, op: Filter["op"]): Filter {
  return operandOf(op) === operandOf(filter.op) ? { ...filter, op } : { ...filter, op, value: "" };
}
