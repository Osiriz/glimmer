import { describe, expect, it } from "vitest";
import type { DataValue } from "./answer";
import { CUSTOMAPI_KEY_MAX_LENGTH, CUSTOMAPI_MAX_STEPS, CUSTOMAPI_TEXT_MAX_LENGTH } from "./constants";
import { SAMPLE_MAX_ENTRIES, SAMPLE_MAX_VALUES, SampleAnswerSchema, shortened, wholeEntries } from "./sample";
import type { Sample } from "./sample";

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
    expect(shortened({ list })).toEqual({
      data: { list: list.slice(0, SAMPLE_MAX_ENTRIES) },
      cut: true,
      partial: [{ at: ["list"], total: SAMPLE_MAX_ENTRIES + 1 }],
    });
    expect(shortened("x".repeat(500)).data).toHaveLength(CUSTOMAPI_TEXT_MAX_LENGTH);
  });

  it("says where a list inside of a list was cut", () => {
    const list = Array.from({ length: SAMPLE_MAX_ENTRIES + 1 }, () => 1);
    expect(shortened([0, { list }]).partial).toEqual([{ at: [1, "list"], total: SAMPLE_MAX_ENTRIES + 1 }]);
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
    const { data, cut, partial } = shortened(Object.fromEntries(names.map((name) => [name, 1])));
    expect(cut).toBe(true);
    expect(partial).toEqual([{ at: [], total: SAMPLE_MAX_VALUES + 5 }]);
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

const long = Array.from({ length: 250 }, (_, index) => ({ index }));
const sampleOf = (data: DataValue): Sample => ({
  ok: true,
  host: "api.example",
  format: "json",
  slow: [],
  ...shortened(data),
});
const listOf = (sample: Sample, name: string): DataValue | undefined =>
  (sample.data as Record<string, DataValue>)[name];

describe("wholeEntries", () => {
  it("tells the true length of a list the sample holds only in part, also after it was sent", () => {
    const sample = SampleAnswerSchema.parse(
      JSON.parse(JSON.stringify(sampleOf({ long, short: [1] }))),
    ) as Sample;
    expect(wholeEntries(sample, listOf(sample, "long"), "list")).toBe(250);
    expect(wholeEntries(sample, listOf(sample, "short"), "list")).toBeNull();
    expect(wholeEntries(sample, undefined, "list")).toBeNull();
  });

  it("knows nothing more of a sample that has all of the answer", () => {
    const sample = sampleOf({ list: [1] });
    expect(wholeEntries(sample, listOf(sample, "list"), "list")).toBeNull();
  });

  it("goes by the longest of lists side by side", () => {
    const sample = sampleOf({ table: { time: long, rain: long.slice(0, 200) } });
    expect(wholeEntries(sample, listOf(sample, "table"), "columns")).toBe(250);
  });

  it("goes by the object itself when its values are the entries, not by the lists in it", () => {
    const sample = sampleOf({ map: { a: long, b: [1] } });
    expect(wholeEntries(sample, listOf(sample, "map"), "map")).toBeNull();
  });

  it("knows nothing of a place the copy does not have", () => {
    const sample: Sample = { ...sampleOf({ long: [1] }), partial: [{ at: ["gone", 0], total: 5 }] };
    expect(wholeEntries(sample, listOf(sample, "long"), "list")).toBeNull();
  });
});

describe("SampleAnswerSchema", () => {
  it("accepts a sample, also one that is null, but none without data", () => {
    const sample = { ok: true, host: "api.example", format: "json", cut: false, slow: [] };
    expect(SampleAnswerSchema.safeParse({ ...sample, data: null }).success).toBe(true);
    expect(SampleAnswerSchema.safeParse({ ...sample, format: "xml", data: 1 }).success).toBe(true);
    expect(SampleAnswerSchema.safeParse(sample).success).toBe(false);
    expect(SampleAnswerSchema.safeParse({ ...sample, data: undefined }).success).toBe(false);
  });
});
