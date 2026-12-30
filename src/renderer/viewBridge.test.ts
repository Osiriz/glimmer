import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cardSources = { invoke: vi.fn() };

vi.mock("./elements", () => ({
  websiteCapture: { capture: vi.fn() },
  viewLayout: { setLayoutSize: vi.fn(), fitWindow: vi.fn() },
}));

import * as elements from "./elements";
import { BuiltInModeSchema } from "../shared/settings";
import { announceLayoutSize, announceWindowFit, viewBridgeFor } from "./viewBridge";

const { viewLayout, websiteCapture } = elements as unknown as {
  viewLayout: { setLayoutSize: ReturnType<typeof vi.fn>; fitWindow: ReturnType<typeof vi.fn> };
  websiteCapture: { capture: ReturnType<typeof vi.fn> };
};

const BUILT_IN_CARDS = BuiltInModeSchema.exclude(["test", "website", "gallery"]).options;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("window", { cardSources });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("viewBridgeFor", () => {
  it.each(BUILT_IN_CARDS)("captures the %s card over its own channel", (mode) => {
    void viewBridgeFor(mode).capture();
    expect(cardSources.invoke.mock.calls).toEqual([[`${mode}:capture`]]);
  });

  it("captures every own card over the same channel", () => {
    void viewBridgeFor("customapi:main").capture();
    expect(cardSources.invoke.mock.calls).toEqual([["customapi:capture"]]);
  });

  it.each(["website", "test", "gallery"] as const)("%s uses the website bridge", (mode) => {
    expect(viewBridgeFor(mode)).toBe(websiteCapture);
  });
});

describe("announceLayoutSize", () => {
  it("hands the frame size to the main process", () => {
    announceLayoutSize(600, 1024, false);
    expect(viewLayout.setLayoutSize).toHaveBeenCalledWith(600, 1024, false);
  });
});

describe("announceWindowFit", () => {
  it("hands the content width the preview needs to the main process", () => {
    announceWindowFit(1470);
    expect(viewLayout.fitWindow).toHaveBeenCalledWith(1470);
  });
});
