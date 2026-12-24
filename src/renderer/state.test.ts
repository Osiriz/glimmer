import { describe, expect, it } from "vitest";
import { Orientation, TURING_3_5_SIZE } from "../shared/display/panelDriver";
import { state } from "./state";

describe("renderer state defaults", () => {
  it("starts disconnected and uninitialized", () => {
    expect(state.lcd).toBeNull();
    expect(state.serialPort).toBeNull();
    expect(state.availableTuringPorts).toEqual([]);
    expect(state.settingsApplied).toBe(false);
  });

  it("defaults to portrait orientation and test mode", () => {
    expect(state.currentOrientation).toBe(Orientation.PORTRAIT);
    expect(state.screenMode).toBe("clock");
  });

  it("offers no simulated displays until a development build asks for them", () => {
    expect(state.simulatedDisplaysEnabled).toBe(false);
  });

  it("assumes the 3.5 inch display until a panel reports its size", () => {
    expect(state.displaySize).toEqual(TURING_3_5_SIZE);
  });

  it("starts with the Content Source Switcher off and no sources picked", () => {
    expect(state.switcherEnabled).toBe(false);
    expect(state.switcherIntervalMin).toBe(1);
    expect(state.switcherOrder).toEqual([]);
  });

  it("has no scene or transfer pipeline until connected", () => {
    expect(state.pixelDiff).toBeNull();
    expect(state.sendLoop).toBeNull();
    expect(state.sceneCanvas).toBeNull();
    expect(state.sceneCtx).toBeNull();
    expect(state.bgCanvas).toBeNull();
    expect(state.frameConverter).toBeNull();
  });

  it("defaults gallery and website modes to inactive", () => {
    expect(state.galleryFiles).toEqual([]);
    expect(state.galleryIndex).toBe(-1);
    expect(state.websiteLoaded).toBe(false);
    expect(state.websiteFrameDirty).toBe(false);
    expect(state.viewFrameDrawn).toBe(false);
    expect(state.deviceHoldUntil).toBe(0);
  });
});

describe("renderer state initial values", () => {
  it("starts every connection flag and list empty", () => {
    expect(state.availableTuringPorts).toEqual([]);
    expect(state.isRefreshingPorts).toBe(false);
    expect(state.settingsApplied).toBe(false);
    expect(state.serialUnavailableLogged).toBe(false);
  });

  it("starts with no website", () => {
    expect(state.websiteUrl).toBe("");
    expect(state.websiteLoaded).toBe(false);
  });

  it("starts the Content Source Switcher off with nothing picked", () => {
    expect(state.switcherEnabled).toBe(false);
    expect(state.switcherOrder).toEqual([]);
  });

  it("starts without any website capture in progress or logged", () => {
    expect(state.websiteCaptureInProgress).toBe(false);
    expect(state.websiteCaptureQueued).toBe(false);
    expect(state.websiteCaptureErrorLogged).toBe(false);
    expect(state.websiteSizeMismatchLogged).toBe(false);
    expect(state.websiteFrameDirty).toBe(false);
    expect(state.viewFrameDrawn).toBe(false);
  });

  it("starts the gallery without files, a current or a next image", () => {
    expect(state.galleryFiles).toEqual([]);
    expect(state.galleryIndex).toBe(-1);
    expect(state.galleryImage).toBeNull();
    expect(state.galleryNextImage).toBeNull();
    expect(state.galleryNextIndex).toBe(-1);
    expect(state.galleryLoadFailedLogged).toBe(false);
    expect(state.galleryCover).toBe(false);
  });

  it("starts with the animation off", () => {
    expect(state.animEnabled).toBe(false);
    expect(state.animLoopRunning).toBe(false);
  });
});
