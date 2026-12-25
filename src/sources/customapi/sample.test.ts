import { describe, expect, it } from "vitest";
import type { DataValue } from "./answer";
import { CUSTOMAPI_KEY_MAX_LENGTH, CUSTOMAPI_MAX_STEPS, CUSTOMAPI_TEXT_MAX_LENGTH } from "./model";
import { SAMPLE_MAX_ENTRIES, SAMPLE_MAX_VALUES, SampleAnswerSchema, shortened } from "./sample";

/**
 * Count the values in a sample.
 * @param value the sample
 * @returns how many there are inside it
 */
function countInside(value: DataValue): number {
  if (typeof value !== "object" || value === null) return 0;
  const inside = Object.values(value) as DataValue[];
  return inside.reduce<number>((sum, each) => sum + 1 + countInside(each), 0);
}

describe("shortened", () => {
  it("copies a small answer as it is", () => {
    const data = { a: 1, b: [true, null, "x"], c: { d: {} } };
    expect(shortened(data)).toEqual({ data, cut: false });
    expect(shortened("x")).toEqual({ data: "x", cut: false });
  });

  it("cuts long lists and long texts", () => {
    const list = Array.from({ length: SAMPLE_MAX_ENTRIES + 1 }, (_, index) => index);
    expect(shortened({ list })).toEqual({ data: { list: list.slice(0, SAMPLE_MAX_ENTRIES) }, cut: true });
    expect(shortened("x".repeat(500)).data).toHaveLength(CUSTOMAPI_TEXT_MAX_LENGTH);
  });

  it("leaves out the deepest values first when there are too many", () => {
    const wide = Object.fromEntries(
      Array.from({ length: 50 }, (_, index) => [`k${index}`, Array.from({ length: 99 }, () => 1)]),
    );
    const { data, cut } = shortened({ wide, last: 5 });
    expect(cut).toBe(true);
    expect(data).toMatchObject({ last: 5 });
    expect(countInside(data)).toBe(SAMPLE_MAX_VALUES);
  });

  it("leaves out the last values of an object that is too large itself", () => {
    const names = Array.from({ length: SAMPLE_MAX_VALUES + 5 }, (_, index) => `k${index}`);
    const { data, cut } = shortened(Object.fromEntries(names.map((name) => [name, 1])));
    expect(cut).toBe(true);
    expect(Object.keys(data as object)).toEqual(names.slice(0, SAMPLE_MAX_VALUES));
  });

  it("ends where a path ends", () => {
    let deep: DataValue = 1;
    for (let step = 0; step < CUSTOMAPI_MAX_STEPS; step += 1) deep = { a: deep };
    expect(shortened(deep).cut).toBe(false);
    expect(shortened({ a: deep }).cut).toBe(true);
  });

  it("leaves out names no path can hold, and takes __proto__ as a name like any other", () => {
    const longest = "k".repeat(CUSTOMAPI_KEY_MAX_LENGTH);
    expect(shortened({ [`${longest}k`]: 1, [longest]: 2 })).toEqual({ data: { [longest]: 2 }, cut: true });
    const { data } = shortened(JSON.parse('{"__proto__":{"x":1}}') as DataValue);
    expect(JSON.stringify(data)).toBe('{"__proto__":{"x":1}}');
  });
});

describe("SampleAnswerSchema", () => {
  it("accepts a sample, also one that is null, but none without data", () => {
    const sample = { ok: true, host: "api.example", format: "json", cut: false };
    expect(SampleAnswerSchema.safeParse({ ...sample, data: null }).success).toBe(true);
    expect(SampleAnswerSchema.safeParse({ ...sample, format: "xml", data: 1 }).success).toBe(true);
    expect(SampleAnswerSchema.safeParse(sample).success).toBe(false);
  });
});
