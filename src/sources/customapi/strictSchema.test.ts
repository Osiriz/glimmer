import { describe, expect, it } from "vitest";
import * as z from "zod";
import { strict } from "./strictSchema";

const Schema = z.object({
  list: z.array(z.object({ a: z.number() })).max(2),
  union: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("x") }),
    z.object({ kind: z.literal("y"), inner: z.object({}) }),
  ]),
  maybe: z.object({}).optional(),
  none: z.object({}).nullable(),
  usual: z.object({ b: z.number() }).default({ b: 7 }),
  changed: z.object({ c: z.number() }).transform(({ c }) => c + 1),
});
const VALUE = { list: [{ a: 1 }], union: { kind: "y", inner: {} }, maybe: {}, none: {}, changed: { c: 1 } };

describe("strict", () => {
  it("reads what is known as the schema does", () => {
    expect(strict(Schema).parse(VALUE)).toEqual(Schema.parse(VALUE));
    expect(strict(Schema).parse({ ...VALUE, maybe: undefined, none: null })).toMatchObject({
      none: null,
      usual: { b: 7 },
      changed: 2,
    });
    expect(strict(Schema).safeParse({ ...VALUE, list: [{ a: 1 }, { a: 1 }, { a: 1 }] }).success).toBe(false);
  });

  it.each([
    [[], { ...VALUE, new: 1 }],
    [["list", 0], { ...VALUE, list: [{ a: 1, new: 1 }] }],
    [["union"], { ...VALUE, union: { kind: "x", new: 1 } }],
    [["union", "inner"], { ...VALUE, union: { kind: "y", inner: { new: 1 } } }],
    [["maybe"], { ...VALUE, maybe: { new: 1 } }],
    [["none"], { ...VALUE, none: { new: 1 } }],
    [["usual"], { ...VALUE, usual: { b: 1, new: 1 } }],
    [["changed"], { ...VALUE, changed: { c: 1, new: 1 } }],
  ])("names what is not known at %j", (path, value) => {
    const { error } = strict(Schema).safeParse(value);
    expect(error?.issues).toMatchObject([{ code: "unrecognized_keys", keys: ["new"], path }]);
  });

  it("leaves the schema it is made of lenient", () => {
    strict(Schema);
    expect(Schema.safeParse({ ...VALUE, new: 1 }).success).toBe(true);
  });
});
