import { describe, expect, it } from "vitest";
import { CUSTOMAPI_DEFAULT_INTERVAL_S } from "./intervals";
import {
  CUSTOMAPI_MAX_CARDS,
  CUSTOMAPI_MAX_FIELDS,
  CUSTOMAPI_MAX_STEPS,
  CustomapiSetupSchema,
  PathSchema,
} from "./model";
import type { CustomapiSetup, Path } from "./model";
import { numberDisplay, pathOf, valuesSetup } from "./testData";

const FIELD = { label: "Power", path: pathOf("power"), display: numberDisplay("graph") };
const SETUP = valuesSetup([FIELD]);
const fields = (count: number): CustomapiSetup => valuesSetup(Array.from({ length: count }, () => FIELD));
const steps = (count: number): Path => pathOf(...Array.from({ length: count }, () => "a"));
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

  it.each([9, 30.5, 3601, Number.NaN])("refuses an interval of %s seconds", (intervalS) => {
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
    for (const index of [-1, 1.5]) {
      expect(PathSchema.safeParse([{ step: "index", index }]).success).toBe(false);
    }
  });
});
