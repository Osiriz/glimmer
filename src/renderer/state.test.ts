import { expect, it } from "vitest";
import { Orientation, TURING_3_5_SIZE } from "../shared/display/panelDriver";
import { galleryState } from "./galleryState";
import { sceneState } from "./sceneState";
import { state } from "./state";
import { switcherState } from "./switcherState";
import { websiteState } from "./websiteState";

it("starts disconnected, with the 3.5 inch display in portrait until a panel reports its size", () => {
  expect(state).toMatchObject({
    lcd: null,
    serialPort: null,
    sendLoop: null,
    displaySize: TURING_3_5_SIZE,
    currentOrientation: Orientation.PORTRAIT,
    displayModel: "auto",
  });
});

it("starts with the clock, no open page and nothing running", () => {
  expect(state).toMatchObject({
    screenMode: "clock",
    activeView: null,
    editorOpen: false,
    settingsApplied: false,
    animEnabled: false,
    animLoopRunning: false,
    // The window is there until the main process says otherwise.
    windowVisible: true,
  });
});

it("offers no simulated displays until a development build asks for them", () => {
  expect(state.simulatedDisplaysEnabled).toBe(false);
});

it("starts without a scene or anything to send", () => {
  expect(sceneState).toMatchObject({
    canvas: null,
    context: null,
    background: null,
    pixelDiff: null,
    converter: null,
    frameDirty: false,
    viewFrameDrawn: false,
    holdUntil: 0,
    retentionRunning: false,
  });
});

it("starts without a website or a capture", () => {
  expect(websiteState).toEqual({
    url: "",
    scroll: null,
    setupOpen: false,
    captureInProgress: false,
    captureQueued: false,
    captureErrorLogged: false,
    sizeMismatchLogged: false,
    scratchCanvas: null,
  });
});

it("starts the gallery without images", () => {
  expect(galleryState).toMatchObject({
    files: [],
    index: -1,
    image: null,
    nextImage: null,
    nextIndex: -1,
    cover: false,
    loadFailedLogged: false,
  });
});

it("starts with the Content Source Switcher off and no sources picked", () => {
  expect(switcherState).toEqual({ enabled: false, intervalMin: 1, order: [] });
});
