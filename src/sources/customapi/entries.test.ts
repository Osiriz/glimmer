import { describe, expect, it } from "vitest";
import type { DataValue } from "./answer";
import { calculate, entriesIn, formOf, goesByTime, isListAnswer, selected } from "./entries";
import type { EntriesDisplay, Filter } from "./model";
import { entriesDisplay, numberDisplay, pathOf } from "./testData";

const NOW = Date.UTC(2026, 11, 26, 12);
const at = (hours: number): string => new Date(NOW + hours * 3_600_000).toISOString();

describe("the form of a value", () => {
  it.each<[string, DataValue, EntriesDisplay["form"] | null]>([
    ["a list", [], "list"],
    ["similar objects", { a: { v: 1 }, b: { v: 2, w: 3 }, note: "x" }, "map"],
    ["objects without a common name", { a: { v: 1 }, b: { w: 2 } }, null],
    ["a single object", { a: { v: 1 } }, null],
    ["objects without values", { a: {}, b: {} }, null],
    ["lists of one length", { time: [1, 2], rain: [3, null], unit: "mm" }, "columns"],
    ["lists of different lengths", { a: [1, 2], b: [1] }, null],
    ["empty lists", { a: [], b: [] }, null],
    ["a single list", { a: [1] }, null],
    ["lists of objects", { a: [{}], b: [{}] }, null],
    ["a list with an object among its values", { a: [1, {}], b: [2, 3] }, null],
    ["a value", 5, null],
    ["nothing", null, null],
  ])("is known for %s", (_name, value, form) => {
    expect(formOf(value)).toBe(form);
  });
});

describe("entriesIn", () => {
  it("has the name of each object beside it", () => {
    expect(entriesIn({ a: { v: 1 }, note: "x", b: { v: 2 } }, "map")).toEqual([
      { key: "a", value: { v: 1 } },
      { key: "b", value: { v: 2 } },
    ]);
  });

  it("puts lists together by the place of their values, also when one is shorter by now", () => {
    expect(entriesIn({ time: [1, 2], rain: [3], unit: "mm" }, "columns")).toEqual([
      { time: 1, rain: 3 },
      { time: 2, rain: null },
    ]);
    expect(entriesIn({ unit: "mm" }, "columns")).toEqual([]);
    expect(entriesIn({ time: [1, 2], unit: "mm", place: "Berlin" }, "columns")).toEqual([
      { time: 1 },
      { time: 2 },
    ]);
  });

  it("tells nothing from no entries", () => {
    for (const form of ["list", "map", "columns"] as const) {
      expect(entriesIn(undefined, form)).toBeNull();
      expect(entriesIn([], form)).toEqual([]);
    }
    expect(entriesIn("x", "map")).toEqual([]);
  });
});

/**
 * Which values meet a condition.
 * @param op the condition
 * @param value what it needs
 * @param values the values
 * @returns those that do
 */
function meeting(op: Filter["op"], value: string, values: readonly DataValue[]): readonly DataValue[] {
  const entries = values.map((each) => ({ v: each }));
  const display = entriesDisplay({ filters: [{ path: pathOf("v"), op, value }] });
  return selected(entries, display, NOW).map((entry) => (entry as { v: DataValue }).v);
}

describe("the conditions", () => {
  it.each<[Filter["op"], string, DataValue[], DataValue[]]>([
    ["above", "5", [4, 5, 6, "7 W", "x", null], [6, "7 W"]],
    ["below", "5", [4, 5, 6, null], [4]],
    ["equal", "5", [4, 5, "5.0", null], [5, "5.0"]],
    ["unequal", "5", [4, 5, null], [4, null]],
    ["above", "", [1, null], [1, null]],
    ["is", " On ", ["on", "ON", "off", null], ["on", "ON"]],
    ["isNot", "on", ["on", "off", null], ["off", null]],
    ["contains", "Le", ["Cellar", "leak", "Bath", null, 5], ["leak"]],
    ["contains", "5", [5, "15", 6], [5, "15"]],
    ["is", " ", ["a", null], ["a", null]],
    ["yes", "", [true, "yes", false, "x", null], [true, "yes"]],
    ["no", "", [true, false, 0, null], [false, 0]],
    ["present", "", [0, false, "", null, "a"], [0, false, "a"]],
    ["missing", "", [0, "", null, "a"], ["", null]],
    ["past", "", [at(-1), at(0), at(1), "x"], [at(-1), at(0)]],
    ["future", "", [at(-1), at(1), "x"], [at(1)]],
    ["last", "2", [at(-3), at(-2), at(-1), at(0), at(1), "x"], [at(-2), at(-1), at(0)]],
    ["next", "2", [at(-1), at(0), at(1), at(3)], [at(0), at(1)]],
    ["next", "", ["x"], ["x"]],
  ])("%s %j", (op, value, values, expected) => {
    expect(meeting(op, value, values)).toEqual(expected);
  });

  it("all have to be met", () => {
    const filters: Filter[] = [
      { path: [], op: "above", value: "1" },
      { path: [], op: "below", value: "4" },
    ];
    expect(selected([1, 2, 3, 4], entriesDisplay({ filters }), NOW)).toEqual([2, 3]);
  });
});

/**
 * Put values in order.
 * @param values the values
 * @param descending whether the largest comes first
 * @returns the values in their order
 */
function inOrder(values: readonly DataValue[], descending = false): readonly DataValue[] {
  return selected(values, entriesDisplay({ sort: { path: [], descending } }), NOW);
}

describe("the order", () => {
  it.each<[DataValue[], DataValue[]]>([
    [
      [10, 9, "100"],
      [9, 10, "100"],
    ],
    [
      [at(1), at(-1)],
      [at(-1), at(1)],
    ],
    [
      ["b10", "b9", "a"],
      ["a", "b9", "b10"],
    ],
    [
      ["b", 5],
      [5, "b"],
    ],
  ])("of %j", (values, expected) => {
    expect(inOrder(values)).toEqual(expected);
    expect(inOrder(values, true)).toEqual(expected.toReversed());
  });

  it("has the unknown ones at the end either way", () => {
    expect(inOrder([null, 2, "", 1])).toEqual([1, 2, null, ""]);
    expect(inOrder([null, 2, "", 1], true)).toEqual([2, 1, null, ""]);
  });

  it("stays that of the answer without one", () => {
    expect(selected([3, 1, 2], entriesDisplay(), NOW)).toEqual([3, 1, 2]);
  });

  it("takes a number that stands for unknown as such", () => {
    const columns = [
      { label: "", path: pathOf("n"), display: { kind: "text" } } as const,
      { label: "", path: pathOf("v"), display: numberDisplay("figure", { unknown: 0 }) },
      { label: "", path: pathOf("w"), display: numberDisplay("figure") },
    ];
    const entries = [{ v: 0 }, { v: 5 }, { v: -1 }];
    const display = entriesDisplay({ columns, sort: { path: pathOf("v"), descending: false } });
    expect(selected(entries, display, NOW)).toEqual([{ v: -1 }, { v: 5 }, { v: 0 }]);
    // What the calculated number says about unknown does not count while the entries are shown.
    const number = numberDisplay("figure", { unknown: 0 });
    const table = entriesDisplay({ show: "table", of: pathOf("v"), number, sort: display.sort });
    expect(selected(entries, table, NOW)).toEqual([{ v: -1 }, { v: 0 }, { v: 5 }]);
  });

  it("keeps the number for unknown when the attribute is also shown as a text", () => {
    const columns: EntriesDisplay["columns"] = [
      { label: "v", path: pathOf("v"), display: numberDisplay("figure", { unknown: -1 }) },
      { label: "as text", path: pathOf("v"), display: { kind: "text" } },
    ];
    const display = entriesDisplay({ columns, filters: [{ path: pathOf("v"), op: "present", value: "" }] });
    expect(selected([{ v: -1 }, { v: 5 }], display, NOW)).toEqual([{ v: 5 }]);
  });
});

const above = (value: string): Filter[] => [{ path: pathOf("v"), op: "above", value }];

describe("calculate", () => {
  const LIST = [{ v: 1 }, { v: 2 }, { v: 6 }, { v: null }];
  const result = (changes: Partial<EntriesDisplay>, value: DataValue | undefined = LIST) =>
    calculate(value, entriesDisplay({ show: "single", of: pathOf("v"), ...changes }), NOW);

  it.each<[EntriesDisplay["fn"], number, number]>([
    ["count", 4, 4],
    ["max", 6, 6],
    ["min", 1, 6],
    ["avg", 3, 6],
    ["sum", 9, 9],
  ])("%s", (fn, number, to) => {
    expect(result({ fn })).toEqual({ number, ends: { from: 0, to } });
  });

  it("goes by the conditions, but measures by all entries", () => {
    expect(result({ fn: "count", filters: above("1") })).toEqual({ number: 2, ends: { from: 0, to: 4 } });
    expect(result({ fn: "sum", filters: above("1") })).toEqual({ number: 8, ends: { from: 0, to: 9 } });
    expect(result({ fn: "min", filters: above("1") })).toEqual({ number: 2, ends: { from: 0, to: 6 } });
  });

  it("knows what it does not know", () => {
    const none = calculate(undefined, entriesDisplay({ show: "single" }), NOW);
    expect(none.number).toBeNull();
    expect(result({ fn: "sum" }, []).number).toBe(0);
    expect(result({ fn: "sum" }, [{ v: "x" }]).number).toBeNull();
    expect(result({ fn: "max", filters: above("9") })).toEqual({ number: null, ends: { from: 0, to: 6 } });
  });

  it("starts a bar below 0 when there are negative numbers", () => {
    expect(result({ fn: "max" }, [{ v: -4 }, { v: 2 }]).ends).toEqual({ from: -4, to: 2 });
  });

  it("leaves out what stands for unknown", () => {
    expect(result({ fn: "min", number: numberDisplay("figure", { unknown: 1 }) }).number).toBe(2);
  });
});

const filtersOf = (...ops: Filter["op"][]): Filter[] =>
  ops.map((op) => ({ path: pathOf("v"), op, value: "1" }));

describe("what a later answer can look like", () => {
  it("reads lists side by side that have one element each, as XML writes them", () => {
    const answer = { "@id": "7", time: "10:00", rain: "1", note: "", more: { x: 1 } };
    expect(entriesIn(answer, "columns")).toEqual([{ time: "10:00", rain: "1" }]);
  });

  it.each([
    ["25 Dec 2026 10:00", "3 Jan 2027 10:00"],
    ["2026-12-25T10:00:00Z", "2027-01-03T10:00:00Z"],
    ["9 W", "25 W"],
    ["1766650000", "1767430000"],
  ])("puts %s before %s", (first, second) => {
    const display = entriesDisplay({ sort: { path: pathOf("v"), descending: false } });
    expect(selected([{ v: second }, { v: first }], display, NOW)).toEqual([{ v: first }, { v: second }]);
  });

  it("knows which conditions go by the time", () => {
    for (const op of ["past", "future", "last", "next"] as const) {
      expect(goesByTime(entriesDisplay({ filters: filtersOf("yes", op) }))).toBe(true);
    }
    expect(goesByTime(entriesDisplay({ filters: filtersOf("above", "present") }))).toBe(false);
  });
});

describe("isListAnswer", () => {
  const usd = { label: "", path: pathOf("value", "usd"), display: { kind: "text" } } as const;
  const eur = { ...usd, path: pathOf("value", "eur") };
  const key = { path: pathOf("key"), display: { kind: "text" } } as const;
  const map = entriesDisplay({ form: "map", name: key, columns: [usd] });
  const time = { path: pathOf("time"), display: { kind: "text" } } as const;
  const columns = entriesDisplay({ form: "columns", name: time });
  const whole: EntriesDisplay["name"] = { path: [], display: { kind: "text" } };

  it.each<[string, EntriesDisplay, DataValue, boolean]>([
    ["entries that are there", map, { a: { usd: 1 }, b: { usd: 2 } }, true],
    ["an error text", map, { error: "limit reached" }, false],
    ["an error object", map, { error: { code: 429 } }, false],
    ["no entries", map, {}, true],
    ["nothing", map, null, true],
    ["an empty element", map, "", true],
    ["an empty list for no entries", map, [], true],
    ["a list with entries", map, [1], false],
    ["empty lists beside their number", columns, { count: 0, time: [], rain: [] }, true],
    ["an object for a count of objects", { ...map, columns: [] }, { a: { usd: 1 } }, true],
    ["lists side by side", columns, { time: [1], rain: [2] }, true],
    ["empty lists side by side", columns, { time: [], rain: [] }, true],
    ["an error with an empty list of details", columns, { error: "x", details: [] }, false],
    ["empty lists beside an error, for objects", map, { error: "x", a: [], b: [] }, false],
    ["a value that only some entries have", map, { a: { usd: 1 }, b: { eur: 2 } }, true],
    ["a column that is gone", { ...map, columns: [usd, eur] }, { a: { usd: 1 }, b: { usd: 2 } }, true],
    ["an error beside its code", columns, { error: "x", code: 5 }, false],
    ["a list", entriesDisplay(), [{ name: "a" }], true],
    ["one element", entriesDisplay(), { name: "a" }, true],
    ["an empty list of XML", entriesDisplay({ form: "map" }), { "@total": "0" }, true],
    ["an error", entriesDisplay(), { error: "x" }, false],
    ["an error for a list of texts", entriesDisplay({ name: whole }), { error: "x" }, false],
  ])("%s", (_name, display, answer, expected) => {
    expect(isListAnswer(answer, display)).toBe(expected);
  });
});

describe("unusual values of a list", () => {
  it("has no entries in a value that is no object", () => {
    expect(entriesIn(null, "map")).toEqual([]);
    expect(entriesIn("ab", "columns")).toEqual([]);
    expect(calculate(undefined, entriesDisplay(), NOW)).toStrictEqual({
      number: null,
      ends: { from: 0, to: 0 },
    });
  });
});

/**
 * The entries that meet a condition on the attribute `v`.
 * @param entries the entries
 * @param filter the condition
 * @returns those that meet it
 */
const kept = (entries: DataValue[], filter: Omit<Filter, "path">): readonly DataValue[] =>
  selected(entries, entriesDisplay({ filters: [{ path: pathOf("v"), ...filter }] }), NOW);

describe("what meets a condition", () => {
  it("tells a value from a missing one", () => {
    expect(kept([{ v: 1 }, {}], { op: "present", value: "" })).toEqual([{ v: 1 }]);
    expect(kept([{ v: 1 }, {}], { op: "missing", value: "" })).toEqual([{}]);
  });

  it("compares texts without the spaces around them and takes a missing one for empty", () => {
    expect(kept([{ v: " X " }], { op: "is", value: "x" })).toEqual([{ v: " X " }]);
    expect(kept([{}], { op: "contains", value: "a" })).toEqual([]);
  });

  it("never counts an entry without a time as a recent one", () => {
    expect(kept([{}], { op: "last", value: "999999999" })).toEqual([]);
  });
});

/**
 * Sort values as a list would.
 * @param values the values of the attribute `v`
 * @param descending whether the largest comes first
 * @returns the values in that order
 */
const order = (values: DataValue[], descending = false): DataValue[] =>
  selected(
    values.map((v, n) => ({ v, n })),
    entriesDisplay({ sort: { path: pathOf("v"), descending } }),
    NOW,
  ).map((entry) => (entry as { v: DataValue }).v);

describe("the order of unusual values", () => {
  it("goes by the number of plain numbers, not by the time they could be", () => {
    // Milliseconds of 2020 and seconds of 2023.
    expect(order([1_600_000_000_000, 1_700_000_000])).toEqual([1_700_000_000, 1_600_000_000_000]);
    expect(order(["1600000000000", "1700000000"])).toEqual(["1700000000", "1600000000000"]);
  });

  it("puts negative numbers and decimals in their order", () => {
    expect(order([-5, -10, 3])).toEqual([-10, -5, 3]);
    expect(order([1.5, 1.25])).toEqual([1.25, 1.5]);
  });

  it("keeps equal values in the order of the answer, either way", () => {
    for (const descending of [false, true]) {
      const entries = [
        { v: 1, n: "a" },
        { v: 1, n: "b" },
      ];
      const display = entriesDisplay({ sort: { path: pathOf("v"), descending } });
      expect(selected(entries, display, NOW)).toEqual(entries);
    }
  });
});
