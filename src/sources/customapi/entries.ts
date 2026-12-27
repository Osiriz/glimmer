/**
 * The entries of a list: which ones are shown, in which order, and a number calculated from them. Everything goes by the
 * attributes the user picked; nothing here knows what they mean.
 */

import { isDataObject } from "./answer";
import type { DataValue } from "./answer";
import type { EntriesDisplay, Filter, NumberDisplay, Path } from "./model";
import { entriesOf, isEmptyElement, scalarText, valueAt } from "./paths";
import { booleanOf, numberOf, timeOf } from "./values";

const HOUR_MS = 3_600_000;
/** One for all comparisons: `localeCompare` with options is many times slower. */
const TEXT_ORDER = new Intl.Collator("en", { numeric: true });

/** Reads an attribute of an entry; a number that stands for "not known" is none. */
type Reader = (entry: DataValue, path: Path) => DataValue | undefined;

/**
 * Whether objects are built alike: all of them have a name in common.
 * @param objects the objects
 * @returns true for two or more such objects
 */
function areAlike(objects: readonly DataValue[]): boolean {
  const [first, second] = objects;
  if (!isDataObject(first) || second === undefined) return false;
  return Object.keys(first).some((name) =>
    objects.every((each) => isDataObject(each) && Object.hasOwn(each, name)),
  );
}

/**
 * What the entries of a value would be made of.
 * @param value the value of the sample
 * @returns the form, null for a value without entries
 */
export function formOf(value: DataValue): EntriesDisplay["form"] | null {
  if (Array.isArray(value)) return "list";
  if (!isDataObject(value)) return null;
  const inside = Object.values(value);
  if (areAlike(inside.filter(isDataObject))) return "map";
  const lists = inside.filter(Array.isArray);
  const [first] = lists;
  const isTable =
    first !== undefined &&
    first.length > 0 &&
    lists.length > 1 &&
    lists.every(
      (list) =>
        list.length === first.length && list.every((each) => each === null || typeof each !== "object"),
    );
  return isTable ? "columns" : null;
}

/**
 * The entries of a value.
 * @param value the value
 * @param form what they are made of
 * @returns the entries, null when there is no value
 */
export function entriesIn(
  value: DataValue | undefined,
  form: EntriesDisplay["form"],
): readonly DataValue[] | null {
  if (form === "list") return entriesOf(value);
  if (value === undefined) return null;
  // An empty list is how some languages write an empty object.
  if (!isDataObject(value)) return [];
  const inside = Object.entries(value);
  if (form === "map") {
    return inside.flatMap(([key, each]) => (isDataObject(each) ? [{ key, value: each }] : []));
  }
  const found = inside.flatMap(([key, each]) => (Array.isArray(each) ? [[key, each] as const] : []));
  // In XML, a list with one element looks like a text.
  const single = inside.flatMap(([key, each]) =>
    key.startsWith("@") || each === "" || scalarText(each) === null ? [] : [[key, [each]] as const],
  );
  const lists = found.length > 0 || single.length < 2 ? found : single;
  return Array.from({ length: Math.max(0, ...lists.map(([, list]) => list.length)) }, (_value, index) =>
    Object.fromEntries(lists.map(([key, list]) => [key, list[index] ?? null] as const)),
  );
}

/**
 * Whether an answer that is a list itself still is that list. An error reported with status 200 is an object as well,
 * but its entries have nothing of what was picked.
 * @param answer the whole answer
 * @param display the display of the list
 * @returns false when the answer is something else
 */
export function isListAnswer(answer: DataValue, display: EntriesDisplay): boolean {
  // An empty list is how some languages write an empty object.
  const isEmptyList = Array.isArray(answer) && answer.length === 0;
  if (!isDataObject(answer))
    return display.form === "list" || isEmptyList || answer === null || answer === "";
  // An answer that is there has entries, if only none.
  const entries = entriesIn(answer, display.form) as readonly DataValue[];
  if (entries.length === 0) {
    const lists = Object.values(answer).filter(Array.isArray);
    // Lists side by side can have other values beside them, such as a count.
    const isEmptyTable = display.form === "columns" && lists.length > 1;
    return isEmptyElement(answer) || isEmptyTable || lists.length === Object.keys(answer).length;
  }
  // The key of an entry is always there, and an entry itself says nothing.
  const inside = display.form === "map" ? 1 : 0;
  const picked = [display.name, ...display.columns].map(({ path }) => path);
  const telling = picked.filter((path) => path.length > inside);
  return telling.length === 0
    ? display.form !== "list"
    : telling.some((path) => entries.some((entry) => valueAt(entry, path) !== undefined));
}

/**
 * Whether the entries that are shown change with the time, also without a new answer.
 * @param display the display of the list
 * @returns true with a condition that compares with the present
 */
export function goesByTime(display: EntriesDisplay): boolean {
  return display.filters.some(({ op }) => op === "past" || op === "future" || op === "last" || op === "next");
}

/**
 * How the attributes are read.
 * @param display the display of the list
 * @returns the reader
 */
function readerOf(display: EntriesDisplay): Reader {
  const unknown = new Map<string, number>();
  const note = (path: Path, shown: NumberDisplay): void => {
    if (shown.unknown !== null) unknown.set(JSON.stringify(path), shown.unknown);
  };
  for (const { path, display: shown } of display.columns) if (shown.kind === "number") note(path, shown);
  if (display.show === "single") note(display.of, display.number);
  return (entry, path) => {
    const value = valueAt(entry, path);
    const none = unknown.size === 0 ? undefined : unknown.get(JSON.stringify(path));
    return none !== undefined && numberOf(value) === none ? undefined : value;
  };
}

/**
 * Whether there is no value.
 * @param value the value
 * @returns true for nothing, null and an empty text
 */
function isMissing(value: DataValue | undefined): boolean {
  return value === undefined || value === null || value === "";
}

/**
 * Whether a value meets a condition.
 * @param value the value of the entry
 * @param filter the condition
 * @param now the present
 * @returns true when it does, and for a condition that is not complete
 */
function meets(value: DataValue | undefined, filter: Filter, now: number): boolean {
  const { op } = filter;
  switch (op) {
    case "present":
      return !isMissing(value);
    case "missing":
      return isMissing(value);
    case "yes":
    case "no":
      return booleanOf(value) === (op === "yes");
    case "is":
    case "isNot":
    case "contains": {
      const wanted = filter.value.trim().toLowerCase();
      if (wanted === "") return true;
      const text = (scalarText(value) ?? "").trim().toLowerCase();
      if (op === "contains") return text.includes(wanted);
      return (text === wanted) === (op === "is");
    }
    case "past":
    case "future": {
      const time = timeOf(value);
      return time !== null && time > now === (op === "future");
    }
    case "last":
    case "next": {
      const hours = numberOf(filter.value);
      if (hours === null) return true;
      const time = timeOf(value);
      if (time === null) return false;
      const ahead = op === "next" ? time - now : now - time;
      return ahead >= 0 && ahead <= hours * HOUR_MS;
    }
    default: {
      const limit = numberOf(filter.value);
      if (limit === null) return true;
      const number = numberOf(value);
      if (op === "equal" || op === "unequal") return (number === limit) === (op === "equal");
      return number !== null && (op === "above" ? number > limit : number < limit);
    }
  }
}

/**
 * A time that is written as a date. Some of them start with the day, which is not the number to go by.
 * @param value the value
 * @returns epoch ms, null for anything else, also for a plain number
 */
function dateOf(value: DataValue | undefined): number | null {
  return typeof value === "string" && Number.isNaN(Number(value)) ? timeOf(value) : null;
}

/**
 * Put entries in order by one of their values: as times or as numbers when all of them are, else as texts.
 * @param entries the entries, each with its value
 * @param descending whether the largest comes first
 * @returns the entries; those without the value come last
 */
function sorted(
  entries: readonly { readonly entry: DataValue; readonly value: DataValue | undefined }[],
  descending: boolean,
): readonly DataValue[] {
  const known = entries.filter(({ value }) => !isMissing(value));
  // Every value is read once: a long list is compared many times, and reading a time is slow.
  let keys: readonly number[] | null = null;
  for (const read of [dateOf, numberOf, timeOf]) {
    keys = readAll(
      known.map(({ value }) => value),
      read,
    );
    if (keys !== null) break;
  }
  const keyed = known.map(({ entry, value }, index) => ({
    entry,
    number: keys?.[index] ?? 0,
    text: keys === null ? String(scalarText(value)) : "",
  }));
  const direction = descending ? -1 : 1;
  const inOrder = keyed.toSorted(
    (a, b) => direction * (keys === null ? TEXT_ORDER.compare(a.text, b.text) : a.number - b.number),
  );
  return [...inOrder, ...entries.filter(({ value }) => isMissing(value))].map(({ entry }) => entry);
}

/**
 * Read every value the same way.
 * @param values the values
 * @param read reads one of them
 * @returns the numbers, null as soon as one value is not read this way
 */
function readAll(
  values: readonly (DataValue | undefined)[],
  read: (value: DataValue | undefined) => number | null,
): readonly number[] | null {
  const numbers: number[] = [];
  for (const value of values) {
    const number = read(value);
    if (number === null) return null;
    numbers.push(number);
  }
  return numbers;
}

/**
 * The entries that are shown.
 * @param entries all entries
 * @param display the display of the list
 * @param now the present
 * @returns those that meet every condition, in their order
 */
export function selected(
  entries: readonly DataValue[],
  display: EntriesDisplay,
  now: number,
): readonly DataValue[] {
  const { filters, sort } = display;
  const read = readerOf(display);
  const wanted = entries.filter((entry) =>
    filters.every((filter) => meets(read(entry, filter.path), filter, now)),
  );
  if (sort === null) return wanted;
  return sorted(
    wanted.map((entry) => ({ entry, value: read(entry, sort.path) })),
    sort.descending,
  );
}

const total = (numbers: readonly number[]): number => numbers.reduce((sum, each) => sum + each, 0);
const largest = (numbers: readonly number[]): number =>
  numbers.reduce((most, each) => Math.max(most, each), -Infinity);
const smallest = (numbers: readonly number[]): number =>
  numbers.reduce((least, each) => Math.min(least, each), Infinity);

/** The ends of a bar that follows the values of a list. */
export interface BarEnds {
  readonly from: number;
  readonly to: number;
}

/**
 * The ends of a bar beside other bars: from 0, or from the smallest number when it is negative, to the largest one.
 * @param numbers the known numbers
 * @returns the ends
 */
export function endsOf(numbers: readonly number[]): BarEnds {
  return { from: Math.min(0, smallest(numbers)), to: Math.max(0, largest(numbers)) };
}

/** A calculated number. */
export interface Calculated {
  /** Null when it is not known. */
  readonly number: number | null;
  /** The ends of its bar: what the number could be without conditions. */
  readonly ends: BarEnds;
}

/**
 * Calculate one number from the entries that are shown.
 * @param value the list
 * @param display the display of the list
 * @param now the present
 * @returns the number
 */
export function calculate(value: DataValue | undefined, display: EntriesDisplay, now: number): Calculated {
  const entries = entriesIn(value, display.form);
  if (entries === null) return { number: null, ends: { from: 0, to: 0 } };
  const wanted = selected(entries, { ...display, sort: null }, now);
  if (display.fn === "count") return { number: wanted.length, ends: { from: 0, to: entries.length } };
  const read = readerOf(display);
  const numbersOf = (some: readonly DataValue[]): number[] =>
    some.map((entry) => numberOf(read(entry, display.of))).filter((number) => number !== null);
  const numbers = numbersOf(wanted);
  const all = numbersOf(entries);
  if (display.fn === "sum") {
    // The sum of nothing is 0, that of entries without a number is not known.
    const isKnown = numbers.length > 0 || wanted.length === 0;
    return { number: isKnown ? total(numbers) : null, ends: endsOf([total(all)]) };
  }
  const ends = endsOf(all);
  if (numbers.length === 0) return { number: null, ends };
  switch (display.fn) {
    case "max":
      return { number: largest(numbers), ends };
    case "min":
      return { number: smallest(numbers), ends };
    case "avg":
      return { number: total(numbers) / numbers.length, ends };
  }
}
