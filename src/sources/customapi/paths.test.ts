import { describe, expect, it } from "vitest";
import type { DataValue } from "./answer";
import type { Path, PathStep } from "./model";
import { entriesOf, scalarText, valueAt } from "./paths";

const key = (name: string): PathStep => ({ step: "key", key: name });
const index = (position: number): PathStep => ({ step: "index", index: position });
const match = (name: string, value: string): PathStep => ({ step: "match", key: name, value });

const DATA: DataValue = {
  inverter: { power: 2840 },
  rooms: [
    { name: "Hall", humidity: 43 },
    { name: "Cellar", humidity: 71, id: 7 },
  ],
  single: { name: "Only", value: 1 },
  none: null,
};

describe("valueAt", () => {
  it.each<[string, Path, DataValue | undefined]>([
    ["the answer itself", [], DATA],
    ["a value of an object", [key("inverter"), key("power")], 2840],
    ["an entry by its position", [key("rooms"), index(0), key("humidity")], 43],
    ["an entry by its name", [key("rooms"), match("name", "Cellar"), key("humidity")], 71],
    ["an entry by a number", [key("rooms"), match("id", "7"), key("name")], "Cellar"],
    ["a single value as a list of one", [key("single"), match("name", "Only"), key("value")], 1],
    ["no entry with this name", [key("rooms"), match("name", "Attic")], undefined],
    ["no entry with this property", [key("rooms"), match("floor", "1")], undefined],
    ["no such position", [key("rooms"), index(9)], undefined],
    ["no such name", [key("inverter"), key("missing"), key("power")], undefined],
    ["a name of a list", [key("rooms"), key("length")], undefined],
    ["a name of a text", [key("rooms"), index(0), key("name"), key("length")], undefined],
    ["an entry of nothing", [key("missing"), index(0)], undefined],
  ])("finds %s", (_what, path, expected) => {
    expect(valueAt(DATA, path)).toEqual(expected);
  });

  it("never reaches what the answer does not have itself", () => {
    for (const name of ["__proto__", "constructor", "toString"]) {
      expect(valueAt(DATA, [key(name)])).toBeUndefined();
      expect(valueAt([{ a: 1 }], [match(name, "x")])).toBeUndefined();
    }
  });
});

describe("entriesOf", () => {
  it("knows a list, a single value, an empty one and none", () => {
    expect(entriesOf([1, 2])).toEqual([1, 2]);
    expect(entriesOf("x")).toEqual(["x"]);
    expect(entriesOf(null)).toEqual([]);
    expect(entriesOf("")).toEqual([]);
    expect(entriesOf(undefined)).toBeNull();
  });
});

describe("scalarText", () => {
  it("writes single values and nothing else", () => {
    expect(scalarText(true)).toBe("true");
    expect(scalarText(0)).toBe("0");
    expect(scalarText("a")).toBe("a");
    for (const value of [null, undefined, [], {}]) expect(scalarText(value)).toBeNull();
  });
});
