/**
 * Reads the answer of an API into one kind of tree, whether it is JSON or XML.
 *
 * An XML element becomes what JSON would have for it: its text when it has nothing else, otherwise an object with its
 * children by name, its attributes with an `@` before the name, and its text as `#text`. Children with the same name
 * become a list. The root element is the tree itself, so its name is in no path.
 *
 * Free of Electron/DOM/network access.
 */

import { parseXml } from "../../sourcekit/xml";
import type { XmlElement, XmlError } from "../../sourcekit/xml";

/** A value of the answer. */
export type DataValue = string | number | boolean | null | DataValue[] | DataObject;
/** An object of the answer. Read it with Object.hasOwn only: the names in it are not ours. */
export interface DataObject {
  readonly [key: string]: DataValue;
}

/** The answer of an API. */
export interface Answer {
  readonly format: "json" | "xml";
  readonly data: DataValue;
}

/**
 * Why an answer is not usable.
 * - `html`: a web page, most often a login page
 * - `unreadable`: neither JSON nor XML
 * - `too-complex`: XML that is nested or large beyond the limits
 */
export type AnswerErrorKind = "html" | "unreadable" | "too-complex";

/** An answer that cannot be read; never contains a part of it. */
export class AnswerError extends Error {
  readonly kind: AnswerErrorKind;

  /**
   * @param kind the failure category
   */
  constructor(kind: AnswerErrorKind) {
    super(`Answer could not be read (${kind})`);
    this.name = "AnswerError";
    this.kind = kind;
  }
}

/**
 * Whether a value is an object of the answer (neither a list nor null).
 * @param value the value
 * @returns true for an object
 */
export function isDataObject(value: DataValue | undefined): value is DataObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * An XML element as a value.
 * @param element the element
 * @returns the value
 */
function elementValue(element: XmlElement): DataValue {
  const text = element.content
    .filter((part) => typeof part === "string")
    .join("")
    .trim();
  const attributes = Object.entries(element.attributes);
  if (attributes.length === 0 && element.children.length === 0) return text;
  const children = new Map<string, DataValue[]>();
  for (const child of element.children) {
    const values = children.get(child.name);
    if (values) values.push(elementValue(child));
    else children.set(child.name, [elementValue(child)]);
  }
  // Object.fromEntries defines the names, so that "__proto__" is a name like any other.
  return Object.fromEntries<DataValue>([
    ...attributes.map(([name, value]) => [`@${name}`, value] as const),
    ...[...children].map(
      ([name, values]) => [name, values.length === 1 ? (values[0] as DataValue) : values] as const,
    ),
    ...(text === "" ? [] : [["#text", text] as const]),
  ]);
}

/** A run of digits that can be a whole number beyond the safe integers. */
const LONG_DIGITS = /(?<![\d.])\d{16,}(?![\d.eE])/;

/**
 * Keep a whole number that does not fit into a number as its digits.
 * @param _name the name of the value
 * @param value the parsed value
 * @param context the text of a single value, where the runtime gives it
 * @param context.source that text
 * @returns the value, or its digits
 */
function exactInteger(_name: string, value: unknown, context?: { readonly source?: string }): unknown {
  if (typeof value !== "number" || Number.isSafeInteger(value)) return value;
  return context?.source !== undefined && /^-?\d+$/.test(context.source) ? context.source : value;
}

/**
 * Parse JSON, with every digit of long whole numbers.
 * @param text the text
 * @returns the tree
 * @throws SyntaxError when it is no JSON
 */
function parseJson(text: string): DataValue {
  if (LONG_DIGITS.test(text)) {
    try {
      return JSON.parse(text, exactInteger) as DataValue;
    } catch {
      // A reviver recurses: an answer nested too deeply for it is read without.
    }
  }
  return JSON.parse(text) as DataValue;
}

/**
 * Read an answer; its first character says whether it is XML.
 * @param source the text of the answer
 * @returns the tree
 * @throws AnswerError when it is neither JSON nor XML, or a web page
 */
export function readAnswer(source: string): Answer {
  const text = source.trim();
  if (!text.startsWith("<")) {
    try {
      return { format: "json", data: parseJson(text) };
    } catch {
      throw new AnswerError("unreadable");
    }
  }
  // Before the XML reader: a web page is rarely well-formed.
  if (/^(?:<\?[^>]{0,200}>\s*)?(?:<!--[^>]{0,500}-->\s*)*(?:<!doctype\s+html|<html)[\s>]/i.test(text)) {
    throw new AnswerError("html");
  }
  try {
    return { format: "xml", data: elementValue(parseXml(text)) };
  } catch (error) {
    // The reader throws nothing else.
    throw new AnswerError((error as XmlError).kind === "too-complex" ? "too-complex" : "unreadable");
  }
}

/** The most values lists of one object can have side by side, counted with the gaps of the shorter ones. */
const MAX_CELLS = 500_000;

/**
 * Whether lists side by side would make more values than there is memory for: every list gets a value in every row, so
 * one long list beside many short ones is small in the answer and huge as a table.
 * @param data the answer
 * @returns true when an object in it has such lists
 */
export function isTooWide(data: DataValue): boolean {
  const open: DataValue[] = [data];
  for (let value = open.pop(); value !== undefined; value = open.pop()) {
    if (typeof value !== "object" || value === null) continue;
    const inside = Array.isArray(value) ? value : Object.values(value);
    let lists = 0;
    let longest = 0;
    for (const each of inside) {
      if (typeof each === "object" && each !== null) open.push(each);
      if (!Array.isArray(each)) continue;
      lists += 1;
      longest = Math.max(longest, each.length);
    }
    if (!Array.isArray(value) && lists * longest > MAX_CELLS) return true;
  }
  return false;
}
