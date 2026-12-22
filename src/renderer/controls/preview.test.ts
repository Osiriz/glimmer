import { beforeEach, describe, expect, it, vi } from "vitest";

const { syncButton } = vi.hoisted(() => ({ syncButton: { addEventListener: vi.fn() } }));

vi.mock("../elements", () => ({ refreshPreviewBtn: syncButton }));
vi.mock("../gallery", () => ({ drawGalleryImage: vi.fn() }));
vi.mock("../scene", () => ({
  drawClock: vi.fn(),
  ensureScene: vi.fn(),
  renderDiff: vi.fn(),
  resetPixelDiff: vi.fn(),
}));
vi.mock("../website", () => ({ captureWebsiteFrame: vi.fn() }));

import { drawGalleryImage } from "../gallery";
import { drawClock, ensureScene, renderDiff, resetPixelDiff } from "../scene";
import { state } from "../state";
import { captureWebsiteFrame } from "../website";
import { refreshPreview, wirePreviewControls } from "./preview";

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(state, { screenMode: "test", websiteLoaded: false, lcd: null });
});

describe("refreshPreview", () => {
  it("redraws the test scene", () => {
    refreshPreview();
    expect(ensureScene).toHaveBeenCalledTimes(1);
    expect(drawClock).toHaveBeenCalledTimes(1);
    expect(captureWebsiteFrame).not.toHaveBeenCalled();
  });

  it("captures a loaded website or template view", () => {
    Object.assign(state, { screenMode: "weather", websiteLoaded: true });
    refreshPreview();
    expect(captureWebsiteFrame).toHaveBeenCalledTimes(1);
    expect(drawClock).not.toHaveBeenCalled();
  });

  it("redraws the gallery image", () => {
    state.screenMode = "gallery";
    refreshPreview();
    expect(drawGalleryImage).toHaveBeenCalledTimes(1);
    expect(drawClock).not.toHaveBeenCalled();
  });

  it("falls back to the test scene for a view mode that is not loaded", () => {
    state.screenMode = "website";
    refreshPreview();
    expect(drawClock).toHaveBeenCalledTimes(1);
  });

  it("resends the whole frame when a display is connected", () => {
    state.lcd = {} as never;
    refreshPreview();
    expect(resetPixelDiff).toHaveBeenCalledTimes(1);
    expect(renderDiff).toHaveBeenCalledTimes(1);
  });

  it("sends nothing without a display", () => {
    refreshPreview();
    expect(renderDiff).not.toHaveBeenCalled();
  });
});

describe("wirePreviewControls", () => {
  it("refreshes on a click of the Sync button", () => {
    wirePreviewControls();
    expect(syncButton.addEventListener).toHaveBeenCalledWith("click", refreshPreview);
  });
});
