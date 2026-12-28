import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./elements", () => ({ orientationSelect: { value: "" } }));
vi.mock("./scene", async () => ({
  drawClock: vi.fn(),
  ensureScene: vi.fn(),
  // The real size rule: orientation decides between 320x480 and 480x320.
  frameSize: (await import("./sceneCore")).frameSize,
  prepareWebsiteScene: vi.fn(),
  renderDiff: vi.fn(),
  resetPixelDiff: vi.fn(),
  resetScene: vi.fn(),
}));
vi.mock("./gallery", () => ({ drawGalleryImage: vi.fn(), prepareGallery: vi.fn() }));
vi.mock("./website", () => ({ captureWebsiteFrame: vi.fn() }));

import { Orientation, TURING_3_5_SIZE } from "../shared/display/panelDriver";
import { applyOrientation } from "./applyOrientation";
import { orientationSelect } from "./elements";
import { drawGalleryImage, prepareGallery } from "./gallery";
import { drawClock, ensureScene, prepareWebsiteScene, renderDiff, resetPixelDiff, resetScene } from "./scene";
import { setDisplaySize } from "./sceneCore";
import { sceneState } from "./sceneState";
import { state } from "./state";
import { captureWebsiteFrame } from "./website";

function resetState(): void {
  Object.assign(state, {
    lcd: null,
    screenMode: "test",
    activeView: null,
    displaySize: TURING_3_5_SIZE,
    currentOrientation: Orientation.PORTRAIT,
  });
  sceneState.viewFrameDrawn = false;
}

// A live LCD on the shared state.
function liveLcd() {
  const lcd = { setOrientation: vi.fn(() => Promise.resolve()) };
  state.lcd = lcd as never;
  return lcd;
}

describe("applyOrientation", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    resetState();
    orientationSelect.value = "landscape";
  });

  afterEach(() => {
    resetState();
    vi.useRealTimers();
  });

  it("does nothing without a display", async () => {
    await applyOrientation();
    expect(renderDiff).not.toHaveBeenCalled();
  });

  it("sends the orientation and redraws the test pattern", async () => {
    const lcd = liveLcd();
    await applyOrientation();
    expect(lcd.setOrientation).toHaveBeenCalledWith(Orientation.LANDSCAPE);
    expect(state.currentOrientation).toBe(Orientation.LANDSCAPE);
    expect(resetScene).toHaveBeenCalledTimes(1);
    expect(ensureScene).toHaveBeenCalledTimes(1);
    expect(drawClock).toHaveBeenCalledTimes(1);
    expect(renderDiff).toHaveBeenCalledTimes(1);
  });

  it("does not submit a frame when asked not to sync", async () => {
    liveLcd();
    await applyOrientation(false);
    expect(renderDiff).not.toHaveBeenCalled();
  });

  it("redraws the gallery image in gallery mode", async () => {
    liveLcd();
    state.screenMode = "gallery";
    await applyOrientation();
    expect(prepareGallery).toHaveBeenCalledTimes(1);
    expect(drawGalleryImage).toHaveBeenCalledTimes(1);
    expect(ensureScene).not.toHaveBeenCalled();
  });

  it("captures the view again after a change of size", async () => {
    liveLcd();
    state.screenMode = "weather";
    state.activeView = "weather";
    const done = applyOrientation();
    // The page needs a moment to follow the new size.
    await vi.advanceTimersByTimeAsync(249);
    expect(captureWebsiteFrame).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(resetScene).toHaveBeenCalledTimes(1);
    expect(prepareWebsiteScene).toHaveBeenCalledTimes(1);
    expect(captureWebsiteFrame).toHaveBeenCalledTimes(1);
  });

  it("starts the new pixel diff before the capture, which sends its frame at once", async () => {
    // Bug this catches: after a quarter turn the first frame was compared with a baseline of the old width.
    liveLcd();
    state.screenMode = "weather";
    state.activeView = "weather";
    const done = applyOrientation();
    await vi.advanceTimersByTimeAsync(250);
    await done;
    expect(resetPixelDiff).toHaveBeenCalledTimes(1);
    expect(vi.mocked(resetPixelDiff).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(captureWebsiteFrame).mock.invocationCallOrder[0] ?? 0,
    );
  });

  it("keeps the captured view frame when only the direction flips", async () => {
    liveLcd();
    state.screenMode = "weather";
    state.activeView = "weather";
    sceneState.viewFrameDrawn = true;
    orientationSelect.value = "reverse_portrait";
    const done = applyOrientation();
    await vi.advanceTimersByTimeAsync(250);
    await done;
    expect(resetScene).not.toHaveBeenCalled();
    expect(prepareWebsiteScene).not.toHaveBeenCalled();
  });

  it("prepares a view mode that has no content yet without capturing", async () => {
    liveLcd();
    state.screenMode = "website";
    await applyOrientation();
    expect(prepareWebsiteScene).toHaveBeenCalledTimes(1);
    expect(captureWebsiteFrame).not.toHaveBeenCalled();
  });

  it("captures the view again when the display turned out to have another size, with the same orientation", async () => {
    // The session reports the size of the panel (openSession) before the init sequence applies the orientation,
    // so the orientation step sees no change of size on its own: the frame of the old size must not be kept.
    liveLcd();
    state.screenMode = "weather";
    state.activeView = "weather";
    sceneState.viewFrameDrawn = true;
    orientationSelect.value = "portrait";
    setDisplaySize({ width: 480, height: 800 });
    const done = applyOrientation(false);
    await vi.advanceTimersByTimeAsync(250);
    await done;
    expect(prepareWebsiteScene).toHaveBeenCalledTimes(1);
    expect(captureWebsiteFrame).toHaveBeenCalledTimes(1);
  });

  it.each([
    { title: "outside a view mode", mode: "test", drawn: true },
    { title: "in a view mode without a captured frame", mode: "weather", drawn: false },
  ] as const)("starts a new scene $title even when the size is the same", async ({ mode, drawn }) => {
    orientationSelect.value = "reverse_portrait";
    liveLcd();
    state.screenMode = mode;
    sceneState.viewFrameDrawn = drawn;
    await applyOrientation();
    expect(resetScene).toHaveBeenCalledTimes(1);
  });

  it("starts a new scene in a view mode when the size changes, even with a captured frame", async () => {
    liveLcd();
    state.screenMode = "weather";
    sceneState.viewFrameDrawn = true;
    orientationSelect.value = "landscape";
    await applyOrientation();
    expect(resetScene).toHaveBeenCalledTimes(1);
  });

  it("primes the pixel diff in gallery mode", async () => {
    liveLcd();
    state.screenMode = "gallery";
    await applyOrientation();
    expect(resetPixelDiff).toHaveBeenCalledTimes(1);
  });
});
