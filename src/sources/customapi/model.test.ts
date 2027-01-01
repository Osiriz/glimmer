import { describe, expect, it } from "vitest";
import { CUSTOMAPI_DEFAULT_INTERVAL_S, CUSTOMAPI_MIN_INTERVAL_S } from "./intervals";
import {
  CUSTOMAPI_MAX_CARDS,
  CUSTOMAPI_MAX_COLUMNS,
  CUSTOMAPI_MAX_FIELDS,
  CUSTOMAPI_MAX_FILTERS,
  CUSTOMAPI_MAX_STEPS,
  CUSTOMAPI_SETUP_MAX_BYTES,
  NUMBER_LOOKS,
  PLAIN_ENTRIES,
} from "./constants";
import { CustomapiDataSchema, CustomapiSetupSchema, DisplaySchema, fitsSettings, PathSchema } from "./model";
import { NEW_CARD_LOOK } from "./ownCards";
import type {
  Column,
  CustomapiSetup,
  EntriesDisplay,
  Filter,
  NumberFormat,
  Path,
  ValueDisplay,
} from "./model";
import { customapiSettings } from "./settings";
import { entriesDisplay, numberDisplay, pathOf, valuesSetup } from "./testData";

const FIELD = { label: "Power", path: pathOf("power"), display: numberDisplay("graph") };
const SETUP = valuesSetup([FIELD]);
const fields = (count: number): CustomapiSetup => valuesSetup(Array.from({ length: count }, () => FIELD));
const steps = (count: number): Path => pathOf(...Array.from({ length: count }, () => "a"));
const formatted = (format: NumberFormat): ValueDisplay => numberDisplay("bar", { format });
const accepts = (setup: unknown): boolean => CustomapiSetupSchema.safeParse(setup).success;

const acceptsList = (changes: Partial<EntriesDisplay>): boolean =>
  accepts(valuesSetup([{ ...FIELD, display: entriesDisplay(changes) }]));

const many = <T>(each: T, length: number): T[] => Array.from({ length }, () => each);

describe("CustomapiSetupSchema", () => {
  it("fills in the interval only", () => {
    const { title, cards } = SETUP;
    expect(CustomapiSetupSchema.parse({ title, cards })).toEqual({
      ...SETUP,
      intervalS: CUSTOMAPI_DEFAULT_INTERVAL_S,
    });
  });

  it("keeps the wishes for the layout, and leaves them out where there are none", () => {
    const [card] = SETUP.cards;
    const asked = {
      ...SETUP,
      columns: 2,
      cards: [{ ...card, wide: true, fields: [{ ...FIELD, size: "large" }] }],
    };
    expect(CustomapiSetupSchema.parse(asked)).toEqual(asked);
    expect(JSON.stringify(CustomapiSetupSchema.parse(SETUP))).toBe(JSON.stringify(SETUP));
    expect(accepts({ ...SETUP, columns: 3 })).toBe(false);
    expect(accepts(valuesSetup([{ ...FIELD, size: "huge" as never }]))).toBe(false);
  });

  it("keeps to the limits of the display", () => {
    const [card] = SETUP.cards;
    const cards = (count: number) => ({ ...SETUP, cards: Array.from({ length: count }, () => card) });
    expect(
      [0, 1, CUSTOMAPI_MAX_CARDS, CUSTOMAPI_MAX_CARDS + 1].map((count) => accepts(cards(count))),
    ).toEqual([false, true, true, false]);
    expect(
      [0, CUSTOMAPI_MAX_FIELDS, CUSTOMAPI_MAX_FIELDS + 1].map((count) => accepts(fields(count))),
    ).toEqual([false, true, false]);
  });

  it.each<ValueDisplay>([
    ...(["ms", "s", "min", "h"] as const).map((unit) => formatted({ type: "duration", unit })),
    ...(["B", "KB", "MB", "GB"] as const).map((unit) => formatted({ type: "bytes", unit, perSecond: true })),
    formatted({ type: "plain", unit: "W", factor: 1, decimals: 4 }),
    numberDisplay("figure", { alert: { when: "above", warn: 1, critical: null } }),
    numberDisplay("figure", { alert: { when: "below", warn: null, critical: 1 } }),
    ...(["good", "bad", "neutral"] as const).map((meaning): ValueDisplay => ({ kind: "boolean", meaning })),
    ...(["clock", "date", "relative"] as const).map((show): ValueDisplay => ({ kind: "time", show })),
    { kind: "status", good: "ok" },
    numberDisplay("bar", { unknown: -1 }),
    { kind: "text" },
    { kind: "text", pattern: "(\\d+)" },
    { kind: "status", good: "ok", pattern: "(\\w+)$" },
    { kind: "colors", colors: [{ text: "high", color: "orange" }], other: "gray" },
    { kind: "colors", colors: [], other: "blue", withText: true, pattern: "x", history: true },
  ])("keeps the display %j, for a value and in a list", (each) => {
    const setup = valuesSetup([{ ...FIELD, display: each }]);
    expect(CustomapiSetupSchema.parse(setup)).toEqual(setup);
    const path: Path = [
      { step: "index", index: 100_000 },
      { step: "match", key: "name", value: "Cellar" },
    ];
    const column: Column = { label: "", path, display: each };
    const list = entriesDisplay({ name: { path, display: { kind: "text" } }, columns: [column] });
    const withList = valuesSetup([{ ...FIELD, display: list }]);
    expect(CustomapiSetupSchema.parse(withList)).toEqual(withList);
  });

  it("keeps all that is set up for a list, whichever look is picked", () => {
    const ops: Filter["op"][] = ["above", "is", "yes", "next", "missing"];
    const looks = { table: "map", tiles: "columns", single: "list" } as const;
    for (const show of ["table", "tiles", "single"] as const) {
      const display = entriesDisplay({
        show,
        form: looks[show],
        filters: ops.map((op) => ({ path: pathOf("a"), op, value: "1" })),
        sort: { path: pathOf("a"), descending: true },
        columns: [{ label: "Tags", path: pathOf("tags"), display: { kind: "count" } }],
        fn: "avg",
        of: pathOf("a"),
      });
      const setup = valuesSetup([{ ...FIELD, display }]);
      expect(CustomapiSetupSchema.parse(setup)).toEqual(setup);
    }
    // What a new list starts with.
    const fresh = valuesSetup([{ ...FIELD, display: PLAIN_ENTRIES }]);
    expect(CustomapiSetupSchema.parse(fresh)).toEqual(fresh);
  });

  it("has a limit for the conditions and the attributes of a list", () => {
    const filter: Filter = { path: [], op: "present", value: "" };
    const column: Column = { label: "", path: [], display: { kind: "text" } };
    expect(acceptsList({ filters: many(filter, CUSTOMAPI_MAX_FILTERS) })).toBe(true);
    expect(acceptsList({ filters: many(filter, CUSTOMAPI_MAX_FILTERS + 1) })).toBe(false);
    expect(acceptsList({ columns: many(column, CUSTOMAPI_MAX_COLUMNS) })).toBe(true);
    expect(acceptsList({ columns: many(column, CUSTOMAPI_MAX_COLUMNS + 1) })).toBe(false);
  });

  it.each([-1, 5, 1.5])("refuses %s decimals", (decimals) => {
    const format = { type: "plain", unit: "", factor: 1, decimals } as const;
    expect(accepts(valuesSetup([{ ...FIELD, display: formatted(format) }]))).toBe(false);
  });

  it("reads bytes that were saved without a unit", () => {
    const saved = { ...FIELD.display, format: { type: "bytes", perSecond: true } };
    expect(DisplaySchema.parse(saved)).toEqual({
      ...FIELD.display,
      format: { type: "bytes", unit: "B", perSecond: true },
    });
  });

  it.each([CUSTOMAPI_MIN_INTERVAL_S, 5])("takes an interval of %s seconds", (intervalS) => {
    expect(accepts({ ...SETUP, intervalS })).toBe(true);
  });

  it.each([1, 30.5, 3601, Number.NaN])("refuses an interval of %s seconds", (intervalS) => {
    expect(accepts({ ...SETUP, intervalS })).toBe(false);
  });

  it.each([Number.NaN, Infinity])("refuses a factor of %s", (factor) => {
    const format = { type: "plain", unit: "", factor, decimals: null } as const;
    expect(accepts(valuesSetup([{ ...FIELD, display: numberDisplay("figure", { format }) }]))).toBe(false);
  });
});

const parsed = (card: unknown) => CustomapiSetupSchema.parse({ ...SETUP, cards: [card] }).cards;

describe("a setup of version 0.19.0", () => {
  const old = Object.fromEntries(
    Object.entries(numberDisplay("bar", { max: 80 })).filter(([key]) => key !== "unknown"),
  );
  const list = { type: "list", title: "Rooms", path: pathOf("rooms"), name: pathOf("name") };

  it("has its lists as the only field of their card, with the bars as they were", () => {
    const value = { path: pathOf("humidity"), display: old };
    const column = { label: "", path: value.path, display: numberDisplay("bar", { min: 0, max: 80 }) };
    const field = { label: "", path: pathOf("rooms"), display: entriesDisplay({ columns: [column] }) };
    expect(parsed({ ...list, value })).toEqual([{ type: "values", title: "Rooms", fields: [field] }]);
  });

  it.each([
    [{ ...old, show: "graph", max: null }, numberDisplay("bar", { min: 0, max: 100 })],
    [{ ...old, show: "figure" }, numberDisplay("figure", { max: 80 })],
    [{ kind: "text" }, { kind: "text" }],
  ])("shows the value %j of a row as before", (display, expected) => {
    const [card] = parsed({ ...list, value: { path: [], display } });
    expect(card?.fields[0]?.display).toMatchObject({ columns: [{ display: expected }] });
  });

  it("keeps a list of names, and the number of the entries", () => {
    expect(parsed({ ...list, value: null })[0]?.fields[0]?.display).toEqual(entriesDisplay());
    const count = { label: "Rooms", path: pathOf("rooms"), display: { kind: "count" } };
    expect(parsed({ type: "values", title: "", fields: [count] })[0]?.fields).toEqual([
      { ...count, display: PLAIN_ENTRIES },
    ]);
  });
});

describe("PathSchema", () => {
  it("has a limit for its steps and takes whole positions only", () => {
    expect(PathSchema.safeParse(steps(CUSTOMAPI_MAX_STEPS)).success).toBe(true);
    expect(PathSchema.safeParse(steps(CUSTOMAPI_MAX_STEPS + 1)).success).toBe(false);
    for (const index of [-1, 1.5, 100_001]) {
      expect(PathSchema.safeParse([{ step: "index", index }]).success).toBe(false);
    }
  });
});

// Four cards with eight fields each.
const fullCards = (path: Path, display: unknown): unknown[] =>
  many({ type: "values", title: "", fields: many({ label: "", path, display }, 8) }, 4);
const loads = (cards: unknown): boolean =>
  customapiSettings.customapiCards.safeParse([{ id: "main", setup: { title: "t", cards }, ...NEW_CARD_LOOK }])
    .success;

describe("a large setup", () => {
  it("of 0.19.0 is still read, and can be started and saved, when it grows by its conversion", () => {
    const cards = fullCards(pathOf(...many("k".repeat(150), 6)), { kind: "count" });
    expect(loads(cards)).toBe(true);
    expect(fitsSettings(CustomapiSetupSchema.parse({ title: "t", cards }))).toBe(true);
  });

  it("that is too large for a request is refused", () => {
    expect(loads(fullCards(pathOf(...many("k".repeat(200), 10)), { kind: "text" }))).toBe(false);
  });
});

it("says of every look of a number what it is", () => {
  const looks = Object.entries(NUMBER_LOOKS).map(([name, look]) => [
    name,
    ...Object.entries(look).flatMap(([trait, has]) => (has ? [trait] : [])),
  ]);
  expect(looks).toEqual([
    ["figure", "inList", "hasSize"],
    ["bar", "filled", "inList", "hasSize"],
    ["segments", "filled", "inList", "hasSize"],
    ["ring", "filled"],
    ["graph", "overTime", "hasSize"],
    ["area", "overTime", "hasSize"],
    ["history", "overTime", "hasSize"],
  ]);
});

it("keeps a time as it is in the column of an old list", () => {
  const value = { path: pathOf("at"), display: { kind: "time", show: "clock" } };
  const card = { type: "list", title: "", path: pathOf("rooms"), name: pathOf("name"), value };
  const [field] = CustomapiSetupSchema.parse({ title: "Home", cards: [card] }).cards[0]!.fields;
  expect(field?.display).toMatchObject({ columns: [{ display: value.display }] });
});

it("fits the settings up to the last byte", () => {
  const setup = valuesSetup([]);
  const room = CUSTOMAPI_SETUP_MAX_BYTES - JSON.stringify({ ...setup, title: "" }).length;
  expect(fitsSettings({ ...setup, title: "x".repeat(room) })).toBe(true);
  expect(fitsSettings({ ...setup, title: "x".repeat(room + 1) })).toBe(false);
});

it("sends at least one card and no more than fit", () => {
  const card = { title: "", fields: [{ label: "", reading: { kind: "text", text: "x" } }] };
  const data = (count: number) => ({
    kind: "data",
    title: "Home",
    stale: false,
    cards: Array.from({ length: count }, () => card),
  });
  const accepted = [0, 1, CUSTOMAPI_MAX_CARDS, CUSTOMAPI_MAX_CARDS + 1].map(
    (count) => CustomapiDataSchema.safeParse(data(count)).success,
  );
  expect(accepted).toEqual([false, true, true, false]);
});
