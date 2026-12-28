/** The sample the editor works with: a copy of the answer that is small enough to be listed. */

import * as z from "zod";
import { LoginKindSchema } from "./connection";
import { isDataObject } from "./answer";
import type { DataValue } from "./answer";
import type { EntriesDisplay } from "./model";
import { CUSTOMAPI_KEY_MAX_LENGTH, CUSTOMAPI_MAX_STEPS, CUSTOMAPI_TEXT_MAX_LENGTH } from "./constants";

/** The most values of a sample. */
export const SAMPLE_MAX_VALUES = 3000;
/** The most entries of a list in a sample. */
export const SAMPLE_MAX_ENTRIES = 100;

/** Why there is no sample. The first ones are failed requests (host/api.ts). */
export const SAMPLE_PROBLEMS = [
  "network",
  "refused",
  "notFound",
  "rate",
  "server",
  "tooLarge",
  "html",
  "shape",
  /** The address leads to another one. */
  "redirect",
  /** The certificate of the address is not trusted. */
  "certificate",
  /** The address may not be asked from here. */
  "address",
  /** The stored or typed record of address and login is not valid. */
  "damaged",
  /** No address is stored. */
  "missing",
] as const;
export type SampleProblem = (typeof SAMPLE_PROBLEMS)[number];

/** A list or an object the copy holds only in part: where it is in the copy, and how many it has in the answer. */
const PartialSchema = z.object({ at: z.array(z.union([z.string(), z.number()])), total: z.number() });
export type PartlyCopied = z.infer<typeof PartialSchema>;

/** For the stored connection: the kind of its login, never who logs in. */
const login = LoginKindSchema.optional();

/** The answer of `customapi:sample`. */
export const SampleAnswerSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    /** The host of the address, to show which one is stored. */
    host: z.string(),
    format: z.enum(["json", "xml"]),
    // The values are read one by one (paths.ts, values.ts), so nothing here depends on their form.
    data: z.custom<DataValue>((value) => value !== undefined),
    /** Whether something was left out. */
    cut: z.boolean(),
    /** The lists and objects something was left out of. */
    partial: z.array(PartialSchema).optional(),
    /** The expressions of the card that take too long on these values: the editor has no time limit of its own. */
    slow: z.array(z.string()),
    login,
  }),
  z.object({ ok: z.literal(false), problem: z.enum(SAMPLE_PROBLEMS), status: z.number(), login }),
]);
export type SampleAnswer = z.infer<typeof SampleAnswerSchema>;
export type Sample = Extract<SampleAnswer, { ok: true }>;

/**
 * The names and values in an object that a path can lead to.
 * @param entries all of them
 * @returns the ones whose name is not too long
 */
function reachable(entries: readonly [string, DataValue][]): readonly [string, DataValue][] {
  return entries.filter(([name]) => name.length <= CUSTOMAPI_KEY_MAX_LENGTH);
}

/**
 * Shorten an answer: long texts and lists are cut, and when there are too many values, the deepest are left out first.
 * @param data the answer
 * @returns the copy, whether something was left out, and of which lists and objects
 */
export function shortened(data: DataValue): {
  readonly data: DataValue;
  readonly cut: boolean;
  readonly partial?: PartlyCopied[];
} {
  let left = SAMPLE_MAX_VALUES;
  let cut = false;
  /** How many values of a list or an object stay. */
  const kept = new Map<DataValue, number>();
  // Level by level, so that one long list at the start does not push out what comes after it.
  let level: DataValue[] = [data];
  for (let depth = 0; level.length > 0; depth += 1) {
    const next: DataValue[] = [];
    for (const value of level) {
      const list = Array.isArray(value);
      if (!list && !isDataObject(value)) continue;
      const all = list ? value : Object.values(value);
      const inside = list ? value : reachable(Object.entries(value)).map(([, each]) => each);
      const limit = Math.min(left, list ? SAMPLE_MAX_ENTRIES : left, depth < CUSTOMAPI_MAX_STEPS ? left : 0);
      const some = inside.slice(0, limit);
      kept.set(value, some.length);
      left -= some.length;
      if (some.length < all.length) cut = true;
      next.push(...some);
    }
    level = next;
  }
  const partial: PartlyCopied[] = [];
  const copy = (value: DataValue, at: PartlyCopied["at"]): DataValue => {
    if (typeof value === "string") return value.slice(0, CUSTOMAPI_TEXT_MAX_LENGTH);
    const count = kept.get(value);
    if (Array.isArray(value)) {
      if (value.length > (count as number)) partial.push({ at, total: value.length });
      return value.slice(0, count).map((each, index) => copy(each, [...at, index]));
    }
    if (!isDataObject(value)) return value;
    const all = reachable(Object.entries(value));
    if (all.length > (count as number)) partial.push({ at, total: all.length });
    // Object.fromEntries defines the names, so that "__proto__" is a name like any other.
    return Object.fromEntries(all.slice(0, count).map(([name, each]) => [name, copy(each, [...at, name])]));
  };
  const copied = copy(data, []);
  return { data: copied, cut, ...(partial.length > 0 ? { partial } : {}) };
}

/** What was looked up in a sample: it is asked for with every value that is written. */
const sizesOf = new WeakMap<Sample, ReadonlyMap<DataValue, number>>();

/**
 * The true sizes of the lists and objects of a sample that are not there as a whole.
 * @param sample the sample
 * @returns the number per value of the copy
 */
function trueSizes(sample: Sample): ReadonlyMap<DataValue, number> {
  const known = sizesOf.get(sample);
  if (known !== undefined) return known;
  const sizes = new Map<DataValue, number>();
  for (const { at, total } of sample.partial ?? []) {
    let value: DataValue | undefined = sample.data;
    for (const step of at) {
      const inside = value as Readonly<Record<string, DataValue>> | undefined;
      value = inside && Object.hasOwn(inside, step) ? inside[step] : undefined;
    }
    if (value !== undefined) sizes.set(value, total);
  }
  sizesOf.set(sample, sizes);
  return sizes;
}

/**
 * How many entries a list has in the answer, when the sample holds only some of them.
 * @param sample the sample
 * @param value the value of the sample the entries are taken from
 * @param form what the entries are made of
 * @returns the number, null when the sample has all of them
 */
export function wholeEntries(
  sample: Sample,
  value: DataValue | undefined,
  form: EntriesDisplay["form"],
): number | null {
  if (value === undefined) return null;
  const sizes = trueSizes(sample);
  // Lists side by side are as long as the longest of them.
  const parts = form === "columns" && isDataObject(value) ? Object.values(value) : [value];
  const totals = parts.flatMap((each) => sizes.get(each) ?? []);
  return totals.length > 0 ? Math.max(...totals) : null;
}
