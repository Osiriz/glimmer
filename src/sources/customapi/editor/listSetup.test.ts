import { describe, expect, it } from "vitest";
import type { DataValue } from "../answer";
import { entriesIn } from "../entries";
import { CUSTOMAPI_MAX_COLUMNS, PLAIN_ENTRIES } from "../constants";
import { DisplaySchema } from "../model";
import type { EntriesDisplay } from "../model";
import { entriesDisplay, pathOf } from "../testData";
import {
  attributeAt,
  attributeName,
  attributesOf,
  canAdd,
  columnOf,
  fieldOf,
  formChoices,
  filterOf,
  numericAttributes,
  opChoices,
  operandHint,
  operandOf,
  pathChoices,
  suggestionsFor,
  unusedAttributes,
  withAttributes,
  withCalculation,
  withFilterAttribute,
  withFilterOp,
  withForm,
  withNumber,
} from "./listSetup";
import type { Attribute } from "./listSetup";
import { treeRows } from "./sampleTree";
import type { RowType, TreeRow } from "./sampleTree";

const TRAINS = [
  { line: "S1", to: "Harbour", at: "2026-12-26T10:00:00Z", delay: 0, cancelled: false, stops: ["a"] },
  { line: "S2", to: "Harbour", at: "2026-12-26T11:00:00Z", delay: 7, cancelled: true, stops: [] },
];

/**
 * The row of a value of a sample.
 * @param data the sample
 * @param name the name of the row
 * @returns the row
 */
function rowOf(data: DataValue, name: string): TreeRow {
  const row = treeRows(data, new Map(), "").find((each) => each.name === name);
  if (row === undefined) throw new Error(`no row ${name}`);
  return row;
}

/**
 * The display a list gets.
 * @param value the list
 * @param format the format of the answer
 * @returns the display
 */
function listOf(value: DataValue, format: "json" | "xml" = "json"): EntriesDisplay {
  const display = fieldOf(rowOf({ list: value, other: 1 }, "list"), format)?.display;
  if (display?.kind !== "entries") throw new Error("expected a list");
  return display;
}
const columnsOf = (display: EntriesDisplay): string[] =>
  display.columns.map(({ path }) => attributeName(path, display.form));

describe("fieldOf", () => {
  it("makes a value of a value, and nothing of an object without entries", () => {
    expect(fieldOf(rowOf({ battery_level: 5 }, "battery_level"), "json")).toMatchObject({
      label: "Battery level",
      display: { kind: "number" },
    });
    expect(fieldOf(rowOf({ a: { b: 1 } }, "a"), "json")).toBeNull();
  });

  it("starts a list with a text that names its entries and the first other attributes", () => {
    const display = listOf(TRAINS);
    expect(display).toMatchObject({ show: "table", form: "list", name: { path: pathOf("line") } });
    expect(columnsOf(display)).toEqual(["to", "at", "delay"]);
    expect(display.name.display).toEqual({ kind: "text" });
    // A number that names them is not rounded or shortened.
    const numbered = listOf([
      { v: 5, id: 1001 },
      { v: 5, id: 1002 },
    ]);
    expect(numbered.name).toEqual({ path: pathOf("id"), display: { kind: "text" } });
  });

  it("knows an object of similar objects and lists beside each other", () => {
    const map = listOf({ one: { usd: 1, eur: 2 }, two: { usd: 3, eur: 4 } });
    expect(map).toMatchObject({ form: "map", name: { path: pathOf("key") } });
    expect(columnsOf(map)).toEqual(["usd", "eur"]);
    const columns = listOf({ time: ["2026-12-26T10:00:00Z", "2026-12-26T11:00:00Z"], rain: [1, 2] });
    expect(columns).toMatchObject({
      form: "columns",
      name: { path: pathOf("time"), display: { kind: "time" } },
    });
    expect(columnsOf(columns)).toEqual(["rain"]);
  });

  it("takes a single XML element for a list of one", () => {
    expect(listOf({ name: "Cellar", humidity: "71" }, "xml")).toMatchObject({
      form: "list",
      name: { path: pathOf("name") },
      columns: [{ path: pathOf("humidity") }],
    });
  });

  it("can be used wherever there is something to show", () => {
    const data = { plain: { c: 1 }, list: [], map: { a: { v: 1 }, b: { v: 1 } }, value: 1, none: null };
    const added = (format: "json" | "xml"): string[] =>
      treeRows(data, new Map(), "")
        .filter((row) => row.depth === 0 && canAdd(row, format))
        .map(({ name }) => name);
    expect(added("json")).toEqual(["list", "map", "value", "none"]);
    expect(added("xml")).toContain("plain");
  });
});

describe("the attributes a list starts with", () => {
  it.each<[string, DataValue[], string, string[]]>([
    [
      "a text rather than a number that names it",
      [
        { id: 1, city: "A" },
        { id: 2, city: "A" },
      ],
      "city",
      ["id"],
    ],
    [
      "a number that names it",
      [
        { v: 5, id: 1 },
        { v: 5, id: 2 },
      ],
      "id",
      ["v"],
    ],
    [
      "a text that names it rather than one that is the same everywhere",
      [
        { id: 1, city: "A", stop: "x" },
        { id: 2, city: "A", stop: "y" },
      ],
      "stop",
      ["id", "city"],
    ],
    ["the first attribute", [{ v: 5, w: 1 }], "v", ["w"]],
    ["the entry itself", ["a", "b"], "", []],
    ["not a list", [{ tags: ["t"], v: 1 }], "v", []],
  ])("names an entry by %s", (_text, entries, name, columns) => {
    const display = withAttributes(PLAIN_ENTRIES, entries);
    expect([attributeName(display.name.path, "list"), columnsOf(display)]).toEqual([name, columns]);
  });

  it("are not picked again, and need an entry", () => {
    const named = entriesDisplay();
    expect(withAttributes(named, TRAINS)).toBe(named);
    const columns = withAttributes({ ...named, name: PLAIN_ENTRIES.name }, TRAINS).columns;
    const unnamed = { ...PLAIN_ENTRIES, columns };
    expect(withAttributes(unnamed, TRAINS)).toBe(unnamed);
    expect(withAttributes(PLAIN_ENTRIES, [])).toBe(PLAIN_ENTRIES);
  });
});

describe("a list drawn as columns", () => {
  const entries = [{ day: "Mon", note: "a", rain: 4, wind: 2 }];
  const note = { label: "", path: pathOf("note"), display: { kind: "text" } } as const;
  const chart = entriesDisplay({ show: "chart", name: { path: pathOf("day"), display: { kind: "text" } } });

  it("gets the first number of its entries when none is picked", () => {
    expect(columnsOf(withNumber({ ...chart, columns: [note] }, entries))).toEqual(["note", "rain"]);
    const picked = withNumber(chart, entries);
    expect(withNumber(picked, entries)).toBe(picked);
    const mixed = { ...picked, columns: [note, ...picked.columns] };
    expect(withNumber(mixed, [{ day: "Mon", rain: 1, wind: 2 }])).toBe(mixed);
    expect(withNumber(chart, [{ day: "Mon" }])).toBe(chart);
    const full = { ...chart, columns: Array.from({ length: CUSTOMAPI_MAX_COLUMNS }, () => note) };
    expect(withNumber(full, entries)).toBe(full);
    const table = { ...chart, show: "table" } as const;
    expect(withNumber(table, entries)).toBe(table);
  });
});

describe("the attributes of a list", () => {
  const attributes = attributesOf(TRAINS);
  const attribute = (name: string) => {
    const found = attributeAt(attributes, pathOf(name));
    if (found === undefined) throw new Error(`no attribute ${name}`);
    return found;
  };

  it("are every value of the entries once, with the first one that is there", () => {
    const entries = [{ a: { b: null }, list: [1] }, { a: { b: "" } }, { a: { b: 6 }, c: 1 }, { c: 2 }];
    expect(attributesOf(entries)).toEqual([
      { path: pathOf("a", "b"), value: 6, type: "number" },
      { path: pathOf("list"), value: [1], type: "list" },
      { path: pathOf("c"), value: 1, type: "number" },
    ]);
  });

  it("read without the object around those of a map", () => {
    const map = entriesIn({ a: { x: { y: 1 } }, b: { x: { y: 2 } } }, "map") ?? [];
    expect(attributesOf(map).map(({ path }) => attributeName(path, "map"))).toEqual(["key", "x.y"]);
    expect(attributeName(pathOf("value", "x"), "list")).toBe("value.x");
  });

  it("become columns by their type; a yes says nothing yet", () => {
    expect(columnOf(attribute("cancelled"))).toEqual({
      label: "Cancelled",
      path: pathOf("cancelled"),
      display: { kind: "boolean", meaning: "neutral" },
    });
    expect(columnOf(attribute("stops")).display).toEqual({ kind: "count" });
  });

  it("are offered with the picked one, also when the sample lacks it", () => {
    const paths = attributes.map(({ path }) => path);
    expect(pathChoices(attributes, null)).toEqual(paths);
    expect(pathChoices(attributes, pathOf("to"))).toEqual(paths);
    expect(pathChoices(attributes, pathOf("gone"))).toEqual([pathOf("gone"), ...paths]);
  });

  it("can be added until they are used or the list is full", () => {
    const display = listOf(TRAINS);
    const names = unusedAttributes(attributes, display).map(({ path }) => attributeName(path, "list"));
    expect(names).toEqual(["cancelled", "stops"]);
    const columns = Array.from({ length: CUSTOMAPI_MAX_COLUMNS }, () => columnOf(attribute("to")));
    expect(unusedAttributes(attributes, { ...display, columns })).toEqual([]);
  });

  it("suggest their different values in order", () => {
    expect(suggestionsFor([{ delay: 12 }, ...TRAINS, { delay: 7 }, {}], pathOf("delay"))).toEqual([
      "0",
      "7",
      "12",
    ]);
    expect(
      suggestionsFor(
        Array.from({ length: 80 }, (_value, index) => index),
        [],
      ),
    ).toHaveLength(50);
  });
});

describe("the conditions", () => {
  const TYPES: RowType[] = ["number", "boolean", "text", "time", "list", "none", "object"];

  it.each(TYPES)("offer something for the type %s, without a value it would need", (type) => {
    const attribute = { path: pathOf("a"), type, value: null };
    const filter = filterOf(attribute);
    const ops = opChoices(attribute, filter.op);
    expect(filter).toEqual({ path: attribute.path, op: ops[0], value: "" });
    expect(new Set(ops).size).toBe(ops.length);
    expect(ops).toEqual(expect.arrayContaining(["present", "missing"]));
    for (const op of ops) {
      const filters = [{ ...filter, op }];
      expect(DisplaySchema.safeParse(entriesDisplay({ filters })).success).toBe(true);
    }
  });

  it("keep the picked one when the type is another one now", () => {
    const text: Attribute = { path: [], type: "text", value: "a" };
    expect(opChoices(text, "above")).toEqual(["above", ...opChoices(text, "is")]);
    expect(opChoices(undefined, "is")).toContain("is");
  });

  it("know what they need", () => {
    const needs = (["above", "below", "equal", "unequal", "is", "isNot", "contains"] as const).map(operandOf);
    expect(needs).toEqual(["number", "number", "number", "number", "text", "text", "text"]);
    expect((["last", "next", "past", "yes", "missing"] as const).map(operandOf)).toEqual([
      "hours",
      "hours",
      null,
      null,
      null,
    ]);
  });
});

describe("the calculation", () => {
  const attributes = attributesOf([{ updated: 1_798_200_000, name: "a", size: "5 GB", load: 1 }]);

  it("takes numbers, also with a unit, but no times", () => {
    expect(numericAttributes(attributes).map(({ path }) => path)).toEqual([pathOf("size"), pathOf("load")]);
  });

  it("starts with the first number and keeps a picked one", () => {
    expect(withCalculation(PLAIN_ENTRIES, "max", attributes)).toMatchObject({
      fn: "max",
      of: pathOf("size"),
    });
    expect(withCalculation(PLAIN_ENTRIES, "max", [])).toMatchObject({ fn: "max", of: [] });
    expect(withCalculation(PLAIN_ENTRIES, "count", attributes).of).toEqual([]);
    const picked = { ...PLAIN_ENTRIES, of: pathOf("load") };
    expect(withCalculation(picked, "sum", attributes)).toMatchObject({ fn: "sum", of: pathOf("load") });
  });
});

const formIn = (value: DataValue, format: "json" | "xml"): unknown => {
  const display = fieldOf(rowOf({ room: value, other: 1 }, "room"), format)?.display;
  return display?.kind === "entries" && display.form;
};

describe("what an entry is", () => {
  const TEXTS = { temperature: { "@unit": "C", "#text": "21" }, humidity: { "@unit": "%", "#text": "40" } };
  const OBJECTS = { north: { t: "1" }, south: { t: "2" } };
  it("takes texts with attributes for the values of one entry", () => {
    expect(formIn(TEXTS, "xml")).toBe("list");
    expect(formIn(OBJECTS, "xml")).toBe("map");
    expect(formIn(TEXTS, "json")).toBe("map");
  });

  it("offers a choice only where there is one", () => {
    expect(formChoices(OBJECTS, "xml", "map")).toEqual(["list", "map"]);
    expect(formChoices({ a: "1" }, "xml", "list")).toEqual(["list"]);
    expect(formChoices(OBJECTS, "json", "map")).toEqual(["map"]);
    expect(formChoices([OBJECTS], "json", "map")).toEqual(["list", "map"]);
    expect(formChoices(undefined, "xml", "map")).toEqual(["map"]);
  });

  it("picks the attributes anew for another form, and keeps the look", () => {
    const filters = [{ path: pathOf("value", "t"), op: "present", value: "" } as const];
    const before = entriesDisplay({ form: "map", show: "tiles", filters });
    const next = withForm(before, "list", OBJECTS);
    expect(next).toMatchObject({ form: "list", show: "tiles", filters: [] });
    expect(next.name.path).toEqual(pathOf("north", "t"));
    expect(withForm(before, "list", undefined).columns).toEqual([]);
  });
});

describe("a changed condition", () => {
  const filter = { path: pathOf("delay"), op: "above", value: "5" } as const;
  const attributes = attributesOf(TRAINS);
  const attribute = (name: string): Attribute => attributeAt(attributes, pathOf(name)) as Attribute;

  it("keeps its comparison for an attribute that suits it, with an empty value", () => {
    expect(withFilterAttribute(filter, attribute("delay"))).toEqual({ ...filter, value: "" });
  });

  it("starts anew for an attribute of another type", () => {
    expect(withFilterAttribute(filter, attribute("cancelled"))).toEqual({
      path: pathOf("cancelled"),
      op: "yes",
      value: "",
    });
  });

  it("keeps its value only for a comparison that needs the same", () => {
    expect(withFilterOp(filter, "below")).toEqual({ ...filter, op: "below" });
    expect(withFilterOp(filter, "present")).toEqual({ ...filter, op: "present", value: "" });
  });
});

describe("operandHint", () => {
  const idle = { text: "customapi.filterIdle", values: {}, isWrong: false };
  const invalid = { text: "customapi.numberInvalid", values: {}, isWrong: true };
  const hours = { text: "customapi.hoursInvalid", values: {}, isWrong: true };
  const read = { text: "customapi.numberRead", values: { read: 1, thousands: 1000 }, isWrong: false };

  it.each([
    [null, "", null],
    ["text", " ", idle],
    ["text", "8x", null],
    ["number", "", idle],
    ["number", "8x", invalid],
    ["number", "-24", null],
    ["number", "1.000", read],
    ["hours", "", idle],
    ["hours", "-24", hours],
    ["hours", "0", hours],
    ["hours", "0.5", null],
  ] as const)("says about %s with '%s'", (operand, typed, expected) => {
    expect(operandHint(operand, typed)).toEqual(expected);
  });
});

describe("unusual entries", () => {
  it("names them by their own name before that of an object inside", () => {
    const display = listOf([
      { info: { name: "x" }, name: "A" },
      { info: { name: "y" }, name: "B" },
    ]);
    expect(display.name.path).toEqual(pathOf("name"));
  });

  it("gets no further column for columns when it is full", () => {
    const columns = Array.from({ length: CUSTOMAPI_MAX_COLUMNS }, () => ({
      label: "",
      path: pathOf("to"),
      display: { kind: "text" as const },
    }));
    const full = entriesDisplay({ show: "chart", columns });
    expect(withNumber(full, TRAINS)).toBe(full);
  });

  it("reads XML with a text in only some elements as a list", () => {
    const value = { a: { "#text": "x", v: 1 }, b: { v: 2 } };
    expect(listOf(value, "xml").form).toBe("list");
  });

  it("picks nothing for a list the sample does not have", () => {
    const { show, number } = entriesDisplay();
    expect(withForm(entriesDisplay(), "list", undefined)).toEqual({ ...PLAIN_ENTRIES, show, number });
  });
});
