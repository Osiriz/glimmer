import { expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../shared/settings";
import { cardColors } from "./cardLook";

const KEYS = {
  follow: "clockUseAppColors",
  primary: "clockHuePrimary",
  secondary: "clockHueSecondary",
} as const;
const OWN = { ...DEFAULT_SETTINGS, clockHuePrimary: 11, clockHueSecondary: 22 };
const APP = { primary: 150, secondary: 60 };

it("shows the colours of the app while the card follows them, else its own", () => {
  expect(cardColors({ ...OWN, clockUseAppColors: true }, KEYS, APP)).toEqual(APP);
  expect(cardColors({ ...OWN, clockUseAppColors: false }, KEYS, APP)).toEqual({ primary: 11, secondary: 22 });
});
