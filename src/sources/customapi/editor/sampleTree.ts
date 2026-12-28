/** The sample as the editor lists it. */

import { isDataObject } from "../answer";
import type { DataValue } from "../answer";
import { CUSTOMAPI_NAME_MAX_LENGTH, CUSTOMAPI_TEXT_MAX_LENGTH } from "../constants";
import { formOf } from "../entries";
import type { Path, PathStep } from "../model";
import { scalarText, valueAt } from "../paths";
import { detectDisplay } from "../values";

/** Names an entry of a list is known by, the best first. */
const IDENTITIES = [
  "name",
  "title",
  "label",
  "friendly_name",
  "displayName",
  "hostname",
  "host",
  "id",
  "entity_id",
  "key",
  "slug",
  "uuid",
  "serial",
  "@name",
  "@id",
];
/** Names that say nothing on their own: the name around them is the better one. */
const GENERIC_NAME = /^(?:value|val|state|status|reading|current|#text|@value)$/i;

/** What stands in a row: an object, a list or a value of a type. */
export type RowType = "object" | "list" | "number" | "boolean" | "text" | "time" | "none";

/** With more values than this only the outermost objects start open. */
const MANY_VALUES = 300;

/** One row of the tree. */
export interface TreeRow {
  /** Identifies the row, also after the sample was loaded again. */
  readonly key: string;
  readonly path: Path;
  readonly depth: number;
  /** The name in the answer; for an entry of a list, how it is chosen; empty for the answer itself. */
  readonly name: string;
  readonly type: RowType;
  /** The value, or the number of entries of a list. */
  readonly text: string;
  readonly value: DataValue;
  /** Whether the rows below are shown, null when there are none or when a search decides it. */
  readonly open: boolean | null;
}

/**
 * Whether a text can name an entry (a longer one may have been cut in the sample).
 * @param text the text
 * @returns true when it can
 */
function isIdentity(text: string | null): text is string {
  return text !== null && text.trim() !== "" && text.length < CUSTOMAPI_TEXT_MAX_LENGTH;
}

/**
 * How well a name identifies an entry.
 * @param name the name
 * @returns its place among the well-known ones, the first is the best
 */
function rankOf(name: string): number {
  const at = IDENTITIES.indexOf(name);
  return at === -1 ? IDENTITIES.length : at;
}

/**
 * The names whose value is different in every entry of a list.
 * @param entries the entries
 * @returns the names, the best first
 */
export function identitiesOf(entries: readonly DataValue[]): readonly string[] {
  const [first] = entries;
  if (!isDataObject(first)) return [];
  return Object.keys(first)
    .filter((name) => IDENTITIES.includes(name) || typeof first[name] === "string")
    .filter((name) => {
      const texts = entries.map((entry) =>
        isDataObject(entry) && Object.hasOwn(entry, name) ? scalarText(entry[name]) : null,
      );
      return texts.every(isIdentity) && new Set(texts).size === texts.length;
    })
    .toSorted((a, b) => rankOf(a) - rankOf(b));
}

/**
 * The ways to choose an entry of a list.
 * @param entries the entries
 * @param index the place of the entry
 * @param names the names that identify an entry
 * @returns the steps: by a value that names it, the best first, and at the end by its place
 */
export function stepsTo(
  entries: readonly DataValue[],
  index: number,
  names = identitiesOf(entries),
): readonly PathStep[] {
  const entry = entries[index];
  const byPlace: PathStep = { step: "index", index };
  if (!isDataObject(entry)) return [byPlace];
  // Every entry has a text for each of the names.
  const named = names.map((key): PathStep => ({
    step: "match",
    key,
    value: scalarText(entry[key]) as string,
  }));
  return [...named, byPlace];
}

/**
 * The step a click takes to an entry: by a well-known name, else by its place.
 * @param steps the ways to choose it
 * @returns the step
 */
function bestStep(steps: readonly PathStep[]): PathStep {
  const [first] = steps;
  return first?.step === "match" && IDENTITIES.includes(first.key) ? first : (steps.at(-1) as PathStep);
}

/**
 * The ways to the entry a path goes through.
 * @param path the path
 * @param at the place of the step that chooses the entry
 * @param data the sample, null without one
 * @returns the steps, none when the sample has no such entry
 */
function waysTo(path: Path, at: number, data: DataValue): readonly PathStep[] {
  const step = path[at] as PathStep;
  const list = valueAt(data, path.slice(0, at));
  const entry = valueAt(data, path.slice(0, at + 1));
  if (!Array.isArray(list) || entry === undefined) return [];
  // Two entries can have the same value, so the place is taken from the path where it says it.
  return stepsTo(list, step.step === "index" ? step.index : list.indexOf(entry));
}

/**
 * How a step reads in the editor.
 * @param step the step
 * @returns for example "power", "[2]" or "[name = Cellar]"
 */
export function stepText(step: PathStep): string {
  if (step.step === "key") return step.key;
  return step.step === "index" ? `[${step.index}]` : `[${step.key} = ${step.value}]`;
}

/**
 * How a path reads in the editor.
 * @param path the path
 * @returns for example "rooms[name = Cellar].humidity"
 */
export function pathText(path: Path): string {
  return path.map(stepText).join(".").replaceAll(".[", "[");
}

/**
 * The type of a value.
 * @param name its name in the answer
 * @param value the value
 * @returns the type
 */
export function typeOf(name: string, value: DataValue): RowType {
  if (value === null || value === "") return "none";
  if (Array.isArray(value)) return "list";
  const kind = detectDisplay(name, value)?.kind;
  if (kind === undefined) return "object";
  return kind === "number" || kind === "boolean" || kind === "time" ? kind : "text";
}

/**
 * The values inside a value.
 * @param value the value
 * @returns each with the step that leads to it
 */
function childrenOf(value: DataValue): readonly { readonly step: PathStep; readonly value: DataValue }[] {
  if (Array.isArray(value)) {
    const names = identitiesOf(value);
    return value.map((entry, index) => ({ step: bestStep(stepsTo(value, index, names)), value: entry }));
  }
  if (!isDataObject(value)) return [];
  return Object.entries(value).map(([key, inside]) => ({ step: { step: "key", key }, value: inside }));
}

/**
 * The key of the row a path leads to. A path can name an entry in another way than the tree does.
 * @param path the path
 * @param data the sample, null without one
 * @returns the key of the row
 */
export function rowKey(path: Path, data: DataValue): string {
  return JSON.stringify(
    path.map((step, at) => {
      const ways = step.step === "key" ? [] : waysTo(path, at, data);
      return ways.length === 0 ? step : bestStep(ways);
    }),
  );
}

/**
 * Whether a sample has more than a number of values.
 * @param data the sample
 * @param limit the number
 * @returns true when it has more
 */
function hasMoreThan(data: DataValue, limit: number): boolean {
  let left = limit;
  const visit = (value: DataValue): boolean => {
    left -= 1;
    if (left < 0) return true;
    return value !== null && typeof value === "object" && Object.values(value).some(visit);
  };
  return visit(data);
}

/**
 * The rows of the tree.
 * @param data the sample
 * @param toggled the rows the user opened or closed: objects start open, lists closed
 * @param search what the user looks for: only rows with it in their path or their value, and what they are in
 * @returns the rows from top to bottom
 */
export function treeRows(
  data: DataValue,
  toggled: ReadonlyMap<string, boolean>,
  search: string,
): readonly TreeRow[] {
  const wanted = search.trim().toLowerCase();
  const many = hasMoreThan(data, MANY_VALUES);
  const rowsOf = (value: DataValue, path: Path, depth: number): readonly TreeRow[] => {
    const step = path.at(-1);
    const name = step === undefined ? "" : stepText(step);
    const type = typeOf(step?.step === "key" ? step.key : "", value);
    const key = JSON.stringify(path);
    const children = childrenOf(value);
    const open =
      children.length === 0
        ? null
        : wanted !== "" || (toggled.get(key) ?? (type !== "list" && (!many || depth === 0)));
    const below =
      open === true ? children.flatMap((child) => rowsOf(child.value, [...path, child.step], depth + 1)) : [];
    const own = scalarText(value) ?? "";
    const isWanted = [pathText(path), own].some((text) => text.toLowerCase().includes(wanted));
    if (below.length === 0 && !isWanted) return [];
    const text = Array.isArray(value) ? String(value.length) : own;
    return [{ key, path, depth, name, type, text, value, open: wanted === "" ? open : null }, ...below];
  };
  // The answer itself is only a row when it can be on a card: as a value, a list or an object with entries.
  if (!isDataObject(data) || formOf(data) !== null) return rowsOf(data, [], 0);
  return childrenOf(data).flatMap((child) => rowsOf(child.value, [child.step], 0));
}

/**
 * The name a value gets on the card.
 * @param path the path
 * @returns for example "Battery level" for `battery_level`, or "Cellar" for `[name = Cellar].value`
 */
export function labelOf(path: Path): string {
  const names = path.flatMap((step) =>
    step.step === "key" ? [step.key] : step.step === "match" ? [step.value] : [],
  );
  const name = names.findLast((each) => !GENERIC_NAME.test(each)) ?? names.at(-1) ?? "";
  const words = name
    .replace(/^[@#]/, "")
    .replace(/([a-z\d])([A-Z])/g, (_, before: string, after: string) => `${before} ${after.toLowerCase()}`)
    .replace(/[_\s]+/g, " ")
    .trim();
  return (words.charAt(0).toUpperCase() + words.slice(1)).slice(0, CUSTOMAPI_NAME_MAX_LENGTH);
}

/**
 * The last name in a path, which can tell what the value means.
 * @param path the path
 * @returns the name
 */
export function lastName(path: Path): string {
  const last = path.at(-1);
  return last?.step === "key" ? last.key : "";
}

/** A list on the way to a value, and the ways to choose the entry the path goes through. */
export interface ListChoice {
  /** The place of the step in the path. */
  readonly at: number;
  /** The way the path takes now is always one of them. */
  readonly steps: readonly PathStep[];
}

/**
 * The lists on the way to a value.
 * @param path the path
 * @param data the sample, null without one
 * @returns the choices
 */
export function listChoices(path: Path, data: DataValue): readonly ListChoice[] {
  return path.flatMap((step, at) => {
    if (step.step === "key") return [];
    const steps = waysTo(path, at, data);
    const known = steps.some((each) => JSON.stringify(each) === JSON.stringify(step));
    return [{ at, steps: known ? steps : [step, ...steps] }];
  });
}
