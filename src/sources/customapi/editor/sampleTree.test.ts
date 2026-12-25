import { describe, expect, it } from "vitest";
import type { DataValue } from "../answer";
import type { Path } from "../model";
import { pathOf } from "../testData";
import {
  fieldOf,
  labelOf,
  lastName,
  listChoices,
  listOf,
  pathsInEntries,
  pathText,
  stepsTo,
  treeRows,
} from "./sampleTree";
import type { TreeRow } from "./sampleTree";

const ROOMS = [
  { name: "Cellar", humidity: 71 },
  { name: "Bath", humidity: 58 },
];
const DATA: DataValue = {
  inverter: {
    power: 2984,
    mode: "eco",
    grid_ok: true,
    updated: "2026-12-25T10:00:00Z",
    none: null,
    blank: "",
  },
  rooms: ROOMS,
  empty: {},
};
const CLOSED = new Map<string, boolean>();
const byName = (name: string): Path[number] => ({ step: "match", key: "name", value: name });
const humidityOf = (step: Path[number]): Path => [...pathOf("rooms"), step, ...pathOf("humidity")];
const at = (index: number): Path[number] => ({ step: "index", index });

/**
 * The rows as short texts.
 * @param rows the rows
 * @returns depth, name, type and text of each
 */
function outline(rows: readonly TreeRow[]): string[] {
  return rows.map(({ depth, name, type, text }) => `${depth} ${name} ${type} ${text}`.trim());
}

/**
 * The row of a path.
 * @param data the sample
 * @param text the path as it reads
 * @returns the row
 */
function rowOf(data: DataValue, text: string): TreeRow {
  const row = treeRows(data, CLOSED, text).find(({ path }) => pathText(path) === text);
  if (row === undefined) throw new Error(`no row ${text}`);
  return row;
}

describe("treeRows", () => {
  it("lists the values with their types: objects are open, lists are closed", () => {
    expect(outline(treeRows(DATA, CLOSED, ""))).toEqual([
      "0 inverter object",
      "1 power number 2984",
      "1 mode text eco",
      "1 grid_ok boolean true",
      "1 updated time 2026-12-25T10:00:00Z",
      "1 none none",
      "1 blank none",
      "0 rooms list 2",
      "0 empty object",
    ]);
    expect(treeRows(DATA, CLOSED, "").map(({ open }) => open)).toEqual([
      true,
      null,
      null,
      null,
      null,
      null,
      null,
      false,
      null,
    ]);
  });

  it("opens and closes what the user toggled", () => {
    const toggled = new Map([
      [rowOf(DATA, "inverter").key, false],
      [rowOf(DATA, "rooms").key, true],
    ]);
    expect(outline(treeRows(DATA, toggled, "")).slice(0, 5)).toEqual([
      "0 inverter object",
      "0 rooms list 2",
      "1 [name = Cellar] object",
      "2 name text Cellar",
      "2 humidity number 71",
    ]);
  });

  it("finds values by their path, also in closed lists, with what they are in", () => {
    expect(outline(treeRows(DATA, CLOSED, " HUMID "))).toEqual([
      "0 rooms list 2",
      "1 [name = Cellar] object",
      "2 humidity number 71",
      "1 [name = Bath] object",
      "2 humidity number 58",
    ]);
    expect(treeRows(DATA, CLOSED, "nowhere")).toEqual([]);
  });

  it("shows an answer that is no object as a row of its own", () => {
    expect(outline(treeRows([1, 2], new Map([["[]", true]]), ""))).toEqual([
      "0  list 2",
      "1 [0] number 1",
      "1 [1] number 2",
    ]);
    expect(outline(treeRows(42, CLOSED, ""))).toEqual(["0  number 42"]);
  });
});

describe("stepsTo", () => {
  it("offers the names that identify an entry, the best first, then its place", () => {
    const entries = [
      { note: "a", id: 7, name: "Cellar", humidity: 71 },
      { note: "b", id: 8, name: "Bath", humidity: 58 },
    ];
    expect(stepsTo(entries, 1)).toEqual([
      byName("Bath"),
      { step: "match", key: "id", value: "8" },
      { step: "match", key: "note", value: "b" },
      at(1),
    ]);
  });

  it.each<[string, DataValue[]]>([
    ["no objects", ["a", "b"]],
    ["the same name twice", [{ name: "a" }, { name: "a" }]],
    ["an entry without the name", [{ name: "a" }, {}]],
    ["an entry that is no object", [{ name: "a" }, 5]],
    ["an empty name", [{ name: "a" }, { name: " " }]],
    ["a name that may be cut", [{ name: "a" }, { name: "b".repeat(200) }]],
  ])("offers only the place with %s", (_, entries) => {
    expect(stepsTo(entries, 0)).toEqual([at(0)]);
  });
});

describe("a click on a value", () => {
  it("chooses an entry by a well-known name, else by its place", () => {
    expect(fieldOf(rowOf(DATA, "rooms[name = Bath].humidity"))).toMatchObject({
      label: "Humidity",
      path: [...pathOf("rooms"), byName("Bath"), ...pathOf("humidity")],
      display: { kind: "number" },
    });
    const unknown = { sensors: [{ note: "a", v: 1 }] };
    expect(rowOf(unknown, "sensors[0].v").path).toEqual([...pathOf("sensors"), at(0), ...pathOf("v")]);
  });

  it("makes no field of an object", () => {
    expect(fieldOf(rowOf(DATA, "inverter"))).toBeNull();
    expect(fieldOf(rowOf(DATA, "rooms"))?.display).toEqual({ kind: "count" });
  });
});

describe("the name of a value", () => {
  it.each<[Path, string]>([
    [pathOf("battery_level"), "Battery level"],
    [pathOf("freeBytes"), "Free bytes"],
    [pathOf("@version"), "Version"],
    [pathOf("battery", "value"), "Battery"],
    [[...pathOf("rooms"), byName("Cellar"), ...pathOf("state")], "Cellar"],
    [[at(0), ...pathOf("value")], "Value"],
    [[at(0)], ""],
    [pathOf("x".repeat(60)), `X${"x".repeat(39)}`],
  ])("%j reads %s", (path, label) => {
    expect(labelOf(path)).toBe(label);
  });

  it("tells what the value means only when it is a name", () => {
    expect(lastName(pathOf("a", "b"))).toBe("b");
    expect(lastName([at(0)])).toBe("");
    expect(lastName([])).toBe("");
  });
});

describe("a card for a list", () => {
  it("shows the name of each entry and the first number", () => {
    const rooms = [{ note: "x", name: "Cellar", humidity: 71 }];
    expect(listOf(pathOf("rooms"), { rooms })).toMatchObject({
      type: "list",
      title: "Rooms",
      path: pathOf("rooms"),
      name: pathOf("name"),
      value: { path: pathOf("humidity"), display: { kind: "number" } },
    });
  });

  it("takes another value when there is no number, and none when there is only the name", () => {
    const states = [{ name: "a", state: "on" }];
    expect(listOf([], states).value).toMatchObject({ path: pathOf("state") });
    expect(listOf([], [{ name: "a" }]).value).toBeNull();
    expect(listOf([], ["a", "b"])).toMatchObject({ name: [], value: null });
  });

  it("needs no identity and no entries", () => {
    const same = [
      { room: "a", humidity: 1 },
      { room: "a", humidity: 2 },
    ];
    expect(listOf([], same)).toMatchObject({ name: pathOf("room"), value: { path: pathOf("humidity") } });
    expect(listOf(pathOf("rooms"), { rooms: [] })).toMatchObject({ name: [], value: null });
    expect(listOf(pathOf("gone"), {})).toMatchObject({ name: [], value: null });
  });

  it("offers every value of the entries once, with the first one that is there", () => {
    const entries = [{ a: { b: null }, list: [1] }, { a: { b: 5 } }, { a: { b: 6 }, c: 1 }];
    expect(pathsInEntries(entries)).toEqual([
      { path: pathOf("a", "b"), value: 5 },
      { path: pathOf("list"), value: [1] },
      { path: pathOf("c"), value: 1 },
    ]);
  });
});

describe("listChoices", () => {
  it("offers the ways to the entry the path goes through", () => {
    const steps = [byName("Bath"), at(1)];
    expect(listChoices(humidityOf(byName("Bath")), DATA)).toEqual([{ at: 1, steps }]);
    expect(listChoices(humidityOf(at(1)), DATA)).toEqual([{ at: 1, steps }]);
    expect(listChoices(pathOf("inverter", "power"), DATA)).toEqual([]);
  });

  it("keeps the way of now when the sample does not have it", () => {
    const humidity: Path[number] = { step: "match", key: "humidity", value: "58" };
    expect(listChoices(humidityOf(humidity), DATA)).toEqual([
      { at: 1, steps: [humidity, byName("Bath"), at(1)] },
    ]);
    expect(listChoices(humidityOf(byName("Attic")), DATA)).toEqual([{ at: 1, steps: [byName("Attic")] }]);
    expect(listChoices(humidityOf(at(0)), null)).toEqual([{ at: 1, steps: [at(0)] }]);
  });
});
