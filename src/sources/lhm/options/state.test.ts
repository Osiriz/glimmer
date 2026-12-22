import { expect, it } from "vitest";
import { LHM_DEFAULT_LAYOUT } from "../model";
import { lhmState } from "./state";

it("starts not set up, without graphs and with a copy of the default layout", () => {
  expect(lhmState).toEqual({ configured: false, layout: LHM_DEFAULT_LAYOUT, history: false });
  expect(lhmState.layout).not.toBe(LHM_DEFAULT_LAYOUT);
});
