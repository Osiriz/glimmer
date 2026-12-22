import { expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../../../src/shared/settings";
import { checkClock } from "./check";

it("sends its own settings and nothing else", () => {
  expect(checkClock({ ...DEFAULT_SETTINGS, clockMinimal: true, clockHuePrimary: 40 })).toEqual({
    ok: true,
    patch: {
      clockUseAppColors: DEFAULT_SETTINGS.clockUseAppColors,
      clockHuePrimary: 40,
      clockHueSecondary: DEFAULT_SETTINGS.clockHueSecondary,
      clockMinimal: true,
    },
    secrets: [],
  });
});
