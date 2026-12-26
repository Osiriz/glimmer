/** The sample the editor works with: a copy of the answer that is small enough to be listed. */

import * as z from "zod";
import { isDataObject } from "./answer";
import type { DataValue } from "./answer";
import { CUSTOMAPI_KEY_MAX_LENGTH, CUSTOMAPI_MAX_STEPS, CUSTOMAPI_TEXT_MAX_LENGTH } from "./model";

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
  }),
  z.object({ ok: z.literal(false), problem: z.enum(SAMPLE_PROBLEMS), status: z.number() }),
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
 * @returns the copy, and whether something was left out
 */
export function shortened(data: DataValue): { readonly data: DataValue; readonly cut: boolean } {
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
  const copy = (value: DataValue): DataValue => {
    if (typeof value === "string") return value.slice(0, CUSTOMAPI_TEXT_MAX_LENGTH);
    const count = kept.get(value);
    if (Array.isArray(value)) return value.slice(0, count).map(copy);
    if (!isDataObject(value)) return value;
    // Object.fromEntries defines the names, so that "__proto__" is a name like any other.
    return Object.fromEntries(
      reachable(Object.entries(value))
        .slice(0, count)
        .map(([name, each]) => [name, copy(each)]),
    );
  };
  return { data: copy(data), cut };
}
