import { describe, expect, it } from "vitest";
import { CUSTOMAPI_DEFAULT_INTERVAL_S, CUSTOMAPI_MIN_INTERVAL_S } from "./intervals";
import {
  CUSTOMAPI_MAX_CARDS,
  CUSTOMAPI_MAX_FIELDS,
  CUSTOMAPI_MAX_STEPS,
  CustomapiSetupSchema,
  DisplaySchema,
  PathSchema,
} from "./model";
import type { CustomapiSetup, Display, NumberFormat, Path } from "./model";
import { numberDisplay, pathOf, valuesSetup } from "./testData";

const FIELD = { label: "Power", path: pathOf("power"), display: numberDisplay("graph") };
const SETUP = valuesSetup([FIELD]);
const fields = (count: number): CustomapiSetup => valuesSetup(Array.from({ length: count }, () => FIELD));
const steps = (count: number): Path => pathOf(...Array.from({ length: count }, () => "a"));
const formatted = (format: NumberFormat): Display => numberDisplay("bar", { format });
const accepts = (setup: unknown): boolean => CustomapiSetupSchema.safeParse(setup).success;

describe("CustomapiSetupSchema", () => {
  it("fills in the interval only", () => {
    const { title, cards } = SETUP;
    expect(CustomapiSetupSchema.parse({ title, cards })).toEqual({
      ...SETUP,
      intervalS: CUSTOMAPI_DEFAULT_INTERVAL_S,
    });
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

  it.each<Display>([
    ...(["ms", "s", "min", "h"] as const).map((unit) => formatted({ type: "duration", unit })),
    ...(["B", "KB", "MB"] as const).map((unit) => formatted({ type: "bytes", unit, perSecond: true })),
    formatted({ type: "plain", unit: "W", factor: 1, decimals: 4 }),
    numberDisplay("figure", { alert: { when: "above", warn: 1, critical: null } }),
    numberDisplay("figure", { alert: { when: "below", warn: null, critical: 1 } }),
    ...(["good", "bad", "neutral"] as const).map((meaning): Display => ({ kind: "boolean", meaning })),
    ...(["clock", "date", "relative"] as const).map((show): Display => ({ kind: "time", show })),
    { kind: "status", good: "ok" },
    { kind: "text" },
    { kind: "count" },
  ])("keeps the display %j, for a value and in a list", (each) => {
    const setup = valuesSetup([{ ...FIELD, display: each }]);
    expect(CustomapiSetupSchema.parse(setup)).toEqual(setup);
    const path: Path = [
      { step: "index", index: 100_000 },
      { step: "match", key: "name", value: "Cellar" },
    ];
    const list = { type: "list", title: "Rooms", path, name: path, value: { path, display: each } } as const;
    expect(CustomapiSetupSchema.parse({ ...setup, cards: [list] }).cards).toEqual([list]);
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

describe("PathSchema", () => {
  it("has a limit for its steps and takes whole positions only", () => {
    expect(PathSchema.safeParse(steps(CUSTOMAPI_MAX_STEPS)).success).toBe(true);
    expect(PathSchema.safeParse(steps(CUSTOMAPI_MAX_STEPS + 1)).success).toBe(false);
    for (const index of [-1, 1.5, 100_001]) {
      expect(PathSchema.safeParse([{ step: "index", index }]).success).toBe(false);
    }
  });
});
