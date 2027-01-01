import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LoginKindSchema } from "./connection";
import { LOGIN_TYPES } from "./editor/connectionForm";
import type { CustomapiSetup } from "./model";
import { CustomapiSetupSchema } from "./model";
import { readSourceFile, SOURCE_FILE_MAX_BYTES, sourceFileName, sourceFileText } from "./sourceFile";
import type { SourceFile, SourceFileParts } from "./sourceFile";
import { entriesDisplay, numberDisplay, pathOf, valuesSetup } from "./testData";

const POWER = { label: "Power", path: pathOf("power"), display: numberDisplay("bar") };
const TEMPERATURE = { label: "", path: pathOf("t"), display: numberDisplay("figure") };
const COLUMN = { label: "Level", path: pathOf("level"), display: numberDisplay("bar") };
const ROOMS = { label: "Rooms", path: pathOf("rooms"), display: entriesDisplay({ columns: [COLUMN] }) };
const SETUP: CustomapiSetup = valuesSetup([POWER, TEMPERATURE, ROOMS]);
const PARTS: SourceFileParts = { setup: SETUP, version: "0.22.0", address: null, login: null };

/** A file that can be changed at any place. */
type Loose = ReturnType<typeof JSON.parse>;

/**
 * Read a file with changes.
 * @param change changes the file
 * @returns what it brings
 */
function read(
  change: (file: Loose, setup: Loose) => void = () => undefined,
): ReturnType<typeof readSourceFile> {
  const file: Loose = JSON.parse(sourceFileText(PARTS));
  change(file, file.setup);
  return readSourceFile(JSON.stringify(file));
}

/**
 * Read a file with changes that can be used.
 * @param change changes the file
 * @returns what it brings
 */
function good(change?: (file: Loose, setup: Loose) => void): SourceFile {
  const result = read(change);
  if (typeof result === "string") throw new Error(result);
  return result;
}

describe("a file", () => {
  it("brings back what was saved", () => {
    const setup = { ...SETUP, note: "First\nsecond", columns: 2 as const };
    const address = { address: "https://example.com/?a={a}&key={token}", placeholders: ["a"] };
    for (const type of LOGIN_TYPES) {
      const login = LoginKindSchema.parse({ type, name: "X-API-Key" });
      const file = readSourceFile(sourceFileText({ setup, version: "0.22.0", address, login }));
      expect(file).toEqual({ setup, savedWith: "0.22.0", address, login, leftOut: [] });
    }
    expect(good()).toEqual({ setup: SETUP, savedWith: "0.22.0", address: null, login: null, leftOut: [] });
  });

  it("holds what the format says and nothing else", () => {
    const file = JSON.parse(sourceFileText({ ...PARTS, login: { type: "address" } }));
    expect(Object.keys(file)).toEqual(["format", "formatVersion", "savedWith", "login", "setup"]);
    expect(file).toMatchObject({
      format: "glimmer-content-source",
      formatVersion: 1,
      login: { type: "token" },
    });
  });

  it("of the first format can still be read in full", () => {
    const text = readFileSync(new URL("fixtures/source-format-1.json", import.meta.url), "utf8");
    const file = readSourceFile(text) as SourceFile;
    expect(file).toMatchObject({
      savedWith: "0.22.0",
      address: { placeholders: ["part", "city"] },
      login: { type: "address" },
      leftOut: [],
    });
    expect(file.setup).toEqual(CustomapiSetupSchema.parse(JSON.parse(text).setup));
    expect(file.setup.cards.map(({ fields }) => fields.length)).toEqual([8, 2, 1]);
  });
});

it.each([
  ["Müllabfuhr London", "0.22.0", "Muellabfuhr-London_Glimmer-0-22-0.json"],
  ["  Café / Straße: \u00C4 ", "1.0.0", "Cafe-Strasse-Ae_Glimmer-1-0-0.json"],
  ["mu\u0308de", "dev", "muede_Glimmer-dev.json"],
  ["Köln Bär Öl Über", "dev", "Koeln-Baer-Oel-Ueber_Glimmer-dev.json"],
  ["天気", "0.22.0", "content-source_Glimmer-0-22-0.json"],
])("the name of a file: %s", (title, version, name) => {
  expect(sourceFileName(title, version)).toBe(name);
});

describe("a file that cannot be used", () => {
  it.each([
    ["{", "noJson"],
    ["null", "other"],
    ["[]", "other"],
    ['{"format":"other"}', "other"],
    ['{"format":"other","formatVersion":1}', "other"],
    // As large as a file may be: it is read.
    [" ".repeat(SOURCE_FILE_MAX_BYTES), "noJson"],
    ['{"format":"glimmer-content-source","setup":{}}', "other"],
    ['{"format":"glimmer-content-source","formatVersion":2,"setup":{}}', "newer"],
    ['{"format":"glimmer-content-source","formatVersion":1}', "empty"],
    ['{"format":"glimmer-content-source","formatVersion":1,"setup":{}}', "empty"],
    ['{"format":"glimmer-content-source","formatVersion":1,"setup":{"cards":7}}', "empty"],
    ['{"format":"glimmer-content-source","formatVersion":1,"setup":{"cards":[null,7]}}', "empty"],
    [" ".repeat(SOURCE_FILE_MAX_BYTES + 1), "tooLarge"],
  ])("%.90s", (text, problem) => {
    expect(readSourceFile(text)).toBe(problem);
  });

  it("is one that is larger than what can be saved", () => {
    const step = { step: "match", key: "k".repeat(200), value: "v".repeat(200) };
    const field = { ...POWER, path: Array.from({ length: 12 }, () => step) };
    const result = read((_file, setup) => {
      setup.cards = [1, 2, 3].map(() => ({
        ...setup.cards[0],
        fields: Array.from({ length: 8 }, () => field),
      }));
    });
    expect(result).toBe("tooLarge");
  });
});

describe("what this version does not know", () => {
  const rows: [string, (setup: Loose, file: Loose) => void, object[]][] = [
    ["a detail of the file", (_setup, file) => (file.new = 1), [{ what: "detail", name: "new", place: [] }]],
    [
      "an address that is none",
      (_setup, file) => (file.address = "a b"),
      [{ what: "detail", name: "address" }],
    ],
    ["a login", (_setup, file) => (file.login = { type: "new" }), [{ what: "detail", name: "login" }]],
    [
      "a header that may not be set",
      (_setup, file) => (file.login = { type: "header", name: "Host" }),
      [{ what: "detail", name: "login" }],
    ],
    ["a detail of the setup", (setup) => (setup.new = 1), [{ what: "detail", name: "new", place: [] }]],
    ["an interval", (setup) => (setup.intervalS = 0), [{ what: "detail", name: "intervalS", place: [] }]],
    ["a number of columns", (setup) => (setup.columns = 3), [{ what: "detail", name: "columns", place: [] }]],
    ["a note", (setup) => (setup.note = 7), [{ what: "detail", name: "note", place: [] }]],
    ["a detail of a section", (setup) => (setup.cards[0].new = 1), [{ name: "new", place: ["Solar"] }]],
    ["a width", (setup) => (setup.cards[0].wide = 1), [{ what: "detail", name: "wide", place: ["Solar"] }]],
    [
      "a size, and a detail of a value without a name",
      (setup) => {
        setup.cards[0].fields[0].size = "huge";
        setup.cards[0].fields[1].display.format.new = 1;
      },
      [
        { what: "detail", name: "size", place: ["Solar", "Power"] },
        { what: "detail", name: "new", place: ["Solar", "2"] },
      ],
    ],
    [
      "a detail of a column and of the name of the entries",
      (setup) => {
        setup.cards[0].fields[2].display.columns[0].new = 1;
        setup.cards[0].fields[2].display.name.new = 1;
      },
      [
        { what: "detail", name: "new", place: ["Solar", "Rooms"] },
        { what: "detail", name: "new", place: ["Solar", "Rooms", "Level"] },
      ],
    ],
  ];
  it.each(rows)("leaves out only %s", (_name, change, expected) => {
    const { setup, leftOut } = good((file, own) => change(own, file));
    expect(leftOut).toMatchObject(expected);
    expect({ ...setup, intervalS: SETUP.intervalS }).toEqual(SETUP);
  });

  it("leaves out a value with another look, and the section when nothing is left in it", () => {
    const { setup, leftOut } = good((_file, own) => {
      own.cards.push({ type: "values", title: "Odd", fields: [{ ...POWER, display: { kind: "map" } }] });
      own.cards.push({ type: "map", title: "New" });
      own.cards[0].fields[0].display.show = "dial";
      // A second issue of a value that is gone already.
      own.cards[0].fields[0].size = "huge";
    });
    expect(setup).toEqual({ ...SETUP, cards: [{ ...SETUP.cards[0], fields: [TEMPERATURE, ROOMS] }] });
    expect(leftOut).toEqual([
      { what: "value", name: "Power", place: ["Solar"] },
      { what: "value", name: "Power", place: ["Odd"] },
      { what: "section", name: "New", place: [] },
      { what: "section", name: "Odd", place: [] },
    ]);
  });

  it("takes an option that is off as one that is not there", () => {
    const { setup, leftOut } = good((_file, own) => {
      const colors = [{ text: "on", color: "green" }];
      own.cards[0].fields[0].display = {
        kind: "colors",
        colors,
        other: "gray",
        withText: false,
        history: false,
      };
      own.cards[0].fields[1].display = { kind: "boolean", meaning: "good", history: false };
    });
    expect(leftOut).toEqual([]);
    const displays = setup.cards[0]?.fields.map(({ display }) => display);
    expect(displays?.[0]).toMatchObject({ kind: "colors", withText: undefined, history: undefined });
    expect(displays?.[1]).toMatchObject({ kind: "boolean", history: undefined });
  });

  it("leaves out a column with another look", () => {
    const { setup, leftOut } = good((_file, own) => {
      own.cards[0].fields[2].display.columns.push({ ...COLUMN, label: "New", display: { kind: "map" } });
    });
    expect(setup).toEqual(SETUP);
    expect(leftOut).toEqual([{ what: "column", name: "New", place: ["Solar", "Rooms"] }]);
  });

  it("goes on when a part has more than one issue", () => {
    const { setup, leftOut } = good((_file, own) => {
      const odd = { ...COLUMN, label: "Odd", display: { kind: "map" }, new: 1 };
      own.cards[0].fields[2].display.columns = [COLUMN, odd, 7];
      own.cards.push({ type: "list", title: "Old", path: 7, name: 7, value: null, new: 1 });
      own.cards[0].fields.push({ ...ROOMS, label: "None", display: { ...ROOMS.display, columns: 7 } }, 7);
    });
    expect(setup).toEqual(SETUP);
    expect(leftOut.map(({ what, name }) => [what, name])).toEqual([
      ["column", "Odd"],
      ["column", "3"],
      ["list", "None"],
      ["value", "5"],
      ["section", "Old"],
    ]);
  });

  it.each([
    ["condition", (list: Loose) => (list.filters = [{ path: [], op: "near", value: "" }])],
    ["detail of a condition", (list: Loose) => (list.filters = [{ path: [], op: "is", value: "", new: 1 }])],
    ["look of the names", (list: Loose) => (list.name.display = { kind: "map" })],
    [
      "condition of a list with other issues",
      (list: Loose) => {
        list.filters = [{ path: [], op: "near", value: "" }];
        list.name.new = 1;
        list.columns[0].new = 1;
      },
    ],
  ])("leaves out the whole list for a %s", (_name, change) => {
    const { setup, leftOut } = good((_file, own) => change(own.cards[0].fields[2].display));
    expect(setup.cards[0]?.fields).toEqual([POWER, TEMPERATURE]);
    expect(leftOut).toEqual([{ what: "list", name: "Rooms", place: ["Solar"] }]);
  });

  it("leaves out what is more than there is room for", () => {
    const { setup, leftOut } = good((_file, own) => {
      const [power, , rooms] = own.cards[0].fields;
      rooms.display.columns = Array.from({ length: 7 }, () => COLUMN);
      own.cards[0].fields = [rooms, ...Array.from({ length: 8 }, () => power)];
      own.cards = Array.from({ length: 5 }, () => own.cards[0]);
    });
    expect(setup.cards.map(({ fields }) => fields.length)).toEqual([8, 8, 8, 8]);
    const count = (what: string): number => leftOut.filter((each) => each.what === what).length;
    expect([count("section"), count("value"), count("column")]).toEqual([1, 4, 4]);
  });

  it("names a part once that is too much and odd as well", () => {
    const { leftOut } = good((_file, own) => {
      own.cards[0].fields = [
        ...Array.from({ length: 8 }, () => POWER),
        { ...ROOMS, display: { kind: "map" } },
      ];
    });
    expect(leftOut).toEqual([{ what: "value", name: "Rooms", place: ["Solar"] }]);
  });

  it("shortens names and notes that are too long, and empties those that are no text", () => {
    const { setup, leftOut } = good((_file, own) => {
      own.title = "t".repeat(41);
      own.note = "n".repeat(1001);
      own.cards[0].title = 7;
      own.cards[0].fields[0].label = "l".repeat(41);
      own.cards[0].fields[2].display.columns[0].label = "c".repeat(41);
      delete own.cards[0].fields[1].label;
    });
    expect([setup.title, setup.note?.length, setup.cards[0]?.title]).toEqual(["t".repeat(40), 1000, ""]);
    expect(setup.cards[0]?.fields.map(({ label }) => label)).toEqual(["l".repeat(40), "", "Rooms"]);
    expect(leftOut.map(({ what, name }) => [what, name])).toEqual([
      ["text", "note"],
      ["text", "title"],
      ["text", "title"],
      ["text", "label"],
      ["text", "label"],
    ]);
  });
});

it("takes out what cannot be seen, and a note that is empty then", () => {
  const { setup } = good((_file, own) => {
    own.title = "A\u202EB\nC\u0007";
    own.note = " \u0000one\r\ntwo\tthree ";
  });
  expect([setup.title, setup.note]).toEqual(["AB C", "one\ntwo\tthree"]);
  expect(good((_file, own) => (own.note = "\u0007 ")).setup.note).toBeUndefined();
});

it("keeps a line break of an old kind", () => {
  expect(good((_file, own) => (own.note = "one\rtwo")).setup.note).toBe("one\ntwo");
});

it("keeps a note that is as long as it may be", () => {
  const { setup, leftOut } = good((_file, own) => (own.note = "n".repeat(1000)));
  expect([setup.note?.length, leftOut]).toEqual([1000, []]);
});

it("says where a note was, which is in no part", () => {
  const { leftOut } = good((_file, own) => (own.note = "n".repeat(1001)));
  expect(leftOut).toEqual([{ what: "text", name: "note", place: [] }]);
});

it.each([
  ["  Solar  ", "Solar"],
  ["   ", "1"],
  [`  ${"s".repeat(50)}`, "s".repeat(40)],
])("calls the section %j in the report %j", (title, called) => {
  const { leftOut } = good((_file, own) => {
    own.cards[0].title = title;
    own.cards[0].new = 1;
  });
  expect(leftOut).toContainEqual({ what: "detail", name: "new", place: [called] });
});

it("cuts the names of unknown details to the length of a name", () => {
  const long = "x".repeat(60);
  const { leftOut } = good((file, own) => {
    file[long] = 1;
    own[`${long}y`] = 1;
  });
  expect(leftOut.map(({ name }) => name)).toEqual(["x".repeat(40), "x".repeat(40)]);
});

it("names a value that is too much once, also when its section has another issue", () => {
  const { leftOut } = good((_file, own) => {
    own.cards[0].new = 1;
    own.cards[0].fields = Array.from({ length: 9 }, () => POWER);
  });
  expect(leftOut.filter(({ what }) => what === "value")).toHaveLength(1);
});

it("says in which list a column was that there is no room for", () => {
  const { leftOut } = good((_file, own) => {
    own.cards[0].fields[2].display.columns = Array.from({ length: 7 }, () => COLUMN);
  });
  expect(leftOut).toEqual([{ what: "column", name: "Level", place: ["Solar", "Rooms"] }]);
});

it.each(["<1.0", "1.0<", "1".repeat(31)])("does not take %j for a version", (savedWith) => {
  expect(good((file) => (file.savedWith = savedWith)).savedWith).toBeNull();
});

it("does not take over a version or placeholders that are none", () => {
  const file = good((own) => {
    own.savedWith = "<b>new</b>";
    own.address = "https://example.com/?a={a}&key={token}";
    own.placeholders = ["a", "Token"];
  });
  expect(file).toMatchObject({ savedWith: null, address: { placeholders: ["a"] }, leftOut: [] });
  expect(
    good((own) => Object.assign(own, { address: "https://example.com/", placeholders: 7 })).address,
  ).toEqual({
    address: "https://example.com/",
    placeholders: [],
  });
});
