import { afterEach, describe, expect, it } from "vitest";
import { isViewOpen } from "./activeView";
import { state } from "./state";

afterEach(() => {
  Object.assign(state, { screenMode: "clock", activeView: null });
});

describe("isViewOpen", () => {
  it.each([
    ["the page of the active mode", "steam", "steam", true],
    ["no page", "steam", null, false],
    ["the page of the mode before", "steam", "weather", false],
    ["another own card", "customapi:a1b2c3d4", "customapi:e5f6a7b8", false],
  ])("answers for %s", (_name, screenMode, activeView, open) => {
    Object.assign(state, { screenMode, activeView });
    expect(isViewOpen()).toBe(open);
  });
});
