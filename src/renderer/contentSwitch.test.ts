import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { controls, bridges } = vi.hoisted(() => {
  /** Minimal stand-in for a DOM control that can fire events. */
  class FakeControl extends EventTarget {
    value = "";
    focus = vi.fn();
    setCustomValidity = vi.fn();
  }
  return {
    controls: {
      screenModeSelect: new FakeControl(),
      websiteUrlInput: new FakeControl(),
    },
    bridges: { websiteCapture: { clear: vi.fn() } },
  };
});

vi.mock("./elements", () => ({
  ...controls,
  ...bridges,
  logger: { debug: vi.fn(), info: vi.fn(), notice: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("./gallery", () => ({
  prepareGallery: vi.fn(() => Promise.resolve()),
  resetGalleryPlayback: vi.fn(),
}));
vi.mock("./scene", () => ({
  drawClock: vi.fn(),
  ensureScene: vi.fn(),
  prepareWebsiteScene: vi.fn(),
  renderDiff: vi.fn(),
  resetPixelDiff: vi.fn(),
  resetScene: vi.fn(),
}));
vi.mock("./settings", () => ({ applyScreenModeUi: vi.fn(), saveSettings: vi.fn() }));
vi.mock("../sourcekit/options/templateCard", () => ({ setCardConnected: vi.fn() }));
vi.mock("./templateSources", () => ({
  TEMPLATE_SOURCES: Object.fromEntries(
    [
      "steam",
      "openrouter",
      "unraid",
      "weather",
      "lhm",
      "rss",
      "calendar",
      "discord",
      "pihole",
      "adguardhome",
      "uptimekuma",
      "beszel",
      "customapi",
      "mediaplayer",
      "clock",
    ].map((mode) => [mode, { autoLoad: vi.fn(() => Promise.resolve()), wire: vi.fn() }]),
  ),
}));
const stopped = vi.hoisted(() => vi.fn());
vi.mock("../sourcekit/options/cardBridge", () => ({
  cardBridge: (mode: string) => ({ stop: () => stopped(mode) }),
}));
vi.mock("./website", () => ({
  cancelWebsiteRetry: vi.fn(),
  endCardHold: vi.fn(),
  holdDeviceFrames: vi.fn(),
  isWebsiteLoading: vi.fn(() => false),
  loadWebsiteUrl: vi.fn(() => Promise.resolve()),
  parseWebsiteUrl: vi.fn(),
}));

import { BuiltInModeSchema, TEMPLATE_MODES } from "../shared/settings";
import type { ScreenModeSetting } from "../shared/settings";
import { customapiState } from "../sources/customapi/options/state";
import { ownCard } from "../sources/customapi/testData";
import { prepareGallery, resetGalleryPlayback } from "./gallery";
import { drawClock, ensureScene, prepareWebsiteScene, renderDiff, resetPixelDiff, resetScene } from "./scene";
import { applyScreenModeUi, saveSettings } from "./settings";
import { state } from "./state";
import { setCardConnected } from "../sourcekit/options/templateCard";
import { TEMPLATE_SOURCES } from "./templateSources";
import {
  cancelWebsiteRetry,
  endCardHold,
  holdDeviceFrames,
  isWebsiteLoading,
  loadWebsiteUrl,
  parseWebsiteUrl,
} from "./website";
import { activateMode, rotateTo, selectScreenMode } from "./contentSwitch";
import { galleryState } from "./galleryState";

/** The card sources with a mode of their own. */
const BUILT_IN_CARDS = BuiltInModeSchema.exclude(["test", "website", "gallery"]).options;

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(state, { screenMode: "test", activeView: "test", lcd: null });
});

describe("selectScreenMode", () => {
  it("applies the mode to the UI first", async () => {
    await selectScreenMode();
    expect(applyScreenModeUi).toHaveBeenCalledTimes(1);
  });

  it("gives up the next try of a webpage that could not be loaded", async () => {
    await selectScreenMode();
    expect(cancelWebsiteRetry).toHaveBeenCalledTimes(1);
  });

  it("no longer waits for the card of the mode before", async () => {
    // Bug this catches: a switch from a card that is still loading to the gallery showed nothing for up to 5 s.
    state.screenMode = "rss";
    await selectScreenMode();
    expect(endCardHold).toHaveBeenCalledTimes(1);
    expect(vi.mocked(endCardHold).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(holdDeviceFrames).mock.invocationCallOrder[0] ?? 0,
    );
  });

  it("shows the test pattern", async () => {
    await selectScreenMode();
    expect(state.activeView).toBeNull();
    expect(bridges.websiteCapture.clear).toHaveBeenCalledTimes(1);
    expect(resetScene).toHaveBeenCalledTimes(1);
    expect(ensureScene).toHaveBeenCalledTimes(1);
    expect(drawClock).toHaveBeenCalledTimes(1);
    expect(resetPixelDiff).toHaveBeenCalledTimes(1);
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(renderDiff).not.toHaveBeenCalled();
  });

  it("sends the test pattern to a connected display", async () => {
    state.lcd = {} as never;
    await selectScreenMode();
    expect(renderDiff).toHaveBeenCalledTimes(1);
  });

  it("prepares the gallery without saving (the folder controls save)", async () => {
    state.screenMode = "gallery";
    state.lcd = {} as never;
    await selectScreenMode();
    expect(prepareGallery).toHaveBeenCalledTimes(1);
    expect(resetPixelDiff).toHaveBeenCalledTimes(1);
    expect(renderDiff).toHaveBeenCalledTimes(1);
    expect(drawClock).not.toHaveBeenCalled();
  });

  it("keeps the images in the gallery and releases them for every other mode", async () => {
    state.screenMode = "gallery";
    await selectScreenMode();
    expect(resetGalleryPlayback).not.toHaveBeenCalled();
    const others = ["test", "website", ...BUILT_IN_CARDS, "customapi:main"] as const;
    for (const mode of others) {
      state.screenMode = mode;
      await selectScreenMode();
    }
    expect(resetGalleryPlayback).toHaveBeenCalledTimes(others.length);
  });

  it("leaves the display alone when another mode took over while the gallery was loading", async () => {
    state.screenMode = "gallery";
    state.lcd = {} as never;
    vi.mocked(prepareGallery).mockImplementationOnce(async () => {
      state.screenMode = "website";
      void selectScreenMode(true);
      vi.mocked(resetPixelDiff).mockClear();
    });
    await selectScreenMode();
    expect(resetPixelDiff).not.toHaveBeenCalled();
    expect(renderDiff).not.toHaveBeenCalled();
  });

  it("does not send the gallery without a display", async () => {
    state.screenMode = "gallery";
    await selectScreenMode();
    expect(renderDiff).not.toHaveBeenCalled();
  });

  it("clears the website and waits for the user to enter a URL", async () => {
    state.screenMode = "website";
    state.lcd = {} as never;
    await selectScreenMode();
    expect(state.activeView).toBeNull();
    expect(prepareWebsiteScene).toHaveBeenCalledTimes(1);
    expect(renderDiff).toHaveBeenCalledTimes(1);
    expect(controls.websiteUrlInput.focus).toHaveBeenCalledTimes(1);
    expect(holdDeviceFrames).not.toHaveBeenCalled();
  });

  it("does not send a black website scene without a display", async () => {
    state.screenMode = "website";
    await selectScreenMode();
    expect(renderDiff).not.toHaveBeenCalled();
  });

  it("keeps the previous image and the focus when the caller loads the website next", async () => {
    state.screenMode = "website";
    state.lcd = {} as never;
    await selectScreenMode(true);
    expect(holdDeviceFrames).toHaveBeenCalledTimes(1);
    expect(renderDiff).not.toHaveBeenCalled();
    expect(controls.websiteUrlInput.focus).not.toHaveBeenCalled();
  });

  it.each(BUILT_IN_CARDS)("starts the %s card and stops the other three", async (mode) => {
    state.screenMode = mode;
    await selectScreenMode();
    expect(stopped.mock.calls.flat()).toEqual(TEMPLATE_MODES.filter((other) => other !== mode));
    expect(setCardConnected).toHaveBeenCalledTimes(TEMPLATE_MODES.length - 1);
    expect(TEMPLATE_SOURCES[mode].autoLoad).toHaveBeenCalledTimes(1);
    expect(state.activeView).toBeNull();
    expect(holdDeviceFrames).toHaveBeenCalledTimes(1);
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });

  it("starts an own card through the source of all of them", async () => {
    state.screenMode = "customapi:main";
    await selectScreenMode();
    expect(stopped.mock.calls.flat()).toEqual(TEMPLATE_MODES.filter((other) => other !== "customapi"));
    expect(TEMPLATE_SOURCES.customapi.autoLoad).toHaveBeenCalledTimes(1);
  });

  it("stops every template source outside the template modes", async () => {
    await selectScreenMode();
    expect(stopped.mock.calls.flat()).toEqual([...TEMPLATE_MODES]);
  });
});

describe("selectScreenMode details", () => {
  it("resets the card state of the other sources, never the other way round", async () => {
    state.screenMode = "steam";
    await selectScreenMode();
    expect(setCardConnected).toHaveBeenCalledTimes(TEMPLATE_MODES.length - 1);
    for (const call of vi.mocked(setCardConnected).mock.calls) expect(call).toEqual([false]);
  });

  it("clears the page capture and primes the scene for a template card", async () => {
    state.screenMode = "steam";
    await selectScreenMode();
    expect(bridges.websiteCapture.clear).toHaveBeenCalledTimes(1);
    expect(prepareWebsiteScene).toHaveBeenCalledTimes(1);
    expect(resetPixelDiff).toHaveBeenCalledTimes(1);
  });

  it("primes the pixel diff in the website mode", async () => {
    state.screenMode = "website";
    await selectScreenMode();
    expect(resetPixelDiff).toHaveBeenCalledTimes(1);
  });
});

describe("activateMode", () => {
  it("shows the clock in place of an own card that was deleted meanwhile", async () => {
    customapiState.cards = [];
    state.screenMode = "rss";
    await activateMode("customapi:main");
    expect(controls.screenModeSelect.value).toBe("clock");
  });

  it("shows an own card like a choice in the dropdown", async () => {
    customapiState.cards = [ownCard("main", "Solar")];
    await activateMode("customapi:main");
    expect(controls.screenModeSelect.value).toBe("customapi:main");
    expect(applyScreenModeUi).toHaveBeenCalledTimes(1);
  });

  it("does nothing for the mode that is already active", async () => {
    await activateMode("test");
    expect(applyScreenModeUi).not.toHaveBeenCalled();
  });

  it("selects the mode in the dropdown, starts its content and saves", async () => {
    state.screenMode = "test";
    vi.mocked(applyScreenModeUi).mockImplementationOnce(() => {
      state.screenMode = "openrouter";
    });
    await activateMode("openrouter");
    expect(controls.screenModeSelect.value).toBe("openrouter");
    expect(TEMPLATE_SOURCES.openrouter.autoLoad).toHaveBeenCalledTimes(1);
    expect(saveSettings).toHaveBeenCalled();
    expect(loadWebsiteUrl).not.toHaveBeenCalled();
  });

  it("loads the saved website address", async () => {
    const url = new URL("https://example.com");
    vi.mocked(parseWebsiteUrl).mockReturnValue(url);
    vi.mocked(applyScreenModeUi).mockImplementationOnce(() => {
      state.screenMode = "website";
    });
    await activateMode("website");
    expect(loadWebsiteUrl).toHaveBeenCalledWith(url);
  });

  it("skips the load when the saved website address is invalid", async () => {
    vi.mocked(parseWebsiteUrl).mockReturnValue(null);
    vi.mocked(applyScreenModeUi).mockImplementationOnce(() => {
      state.screenMode = "website";
    });
    await activateMode("website");
    expect(loadWebsiteUrl).not.toHaveBeenCalled();
  });

  it("prepares the website as the caller loads it next: the old image stays, the focus does not move", async () => {
    state.screenMode = "test";
    state.lcd = {} as never;
    vi.mocked(parseWebsiteUrl).mockReturnValue(new URL("https://example.com"));
    vi.mocked(applyScreenModeUi).mockImplementationOnce(() => {
      state.screenMode = "website";
    });
    await activateMode("website");
    expect(holdDeviceFrames).toHaveBeenCalledTimes(1);
    expect(renderDiff).not.toHaveBeenCalled();
    expect(controls.websiteUrlInput.focus).not.toHaveBeenCalled();
    // Selecting the website saves nothing by itself; the activation does.
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });

  it("loads a website address only for the website mode", async () => {
    vi.mocked(parseWebsiteUrl).mockReturnValue(new URL("https://example.com"));
    vi.mocked(applyScreenModeUi).mockImplementationOnce(() => {
      state.screenMode = "steam";
    });
    state.screenMode = "test";
    await activateMode("steam");
    expect(loadWebsiteUrl).not.toHaveBeenCalled();
  });
});

describe("rotateTo", () => {
  beforeEach(() => {
    state.screenMode = "clock";
    galleryState.image = null;
    vi.mocked(applyScreenModeUi).mockImplementation(() => {
      state.screenMode = controls.screenModeSelect.value as ScreenModeSetting;
    });
    for (const mode of ["clock", "steam", "rss"] as const) {
      vi.mocked(TEMPLATE_SOURCES[mode].autoLoad).mockImplementation(async () => {
        state.activeView = mode;
      });
    }
  });

  afterEach(() => {
    vi.mocked(applyScreenModeUi).mockReset();
    for (const source of Object.values(TEMPLATE_SOURCES)) vi.mocked(source.autoLoad).mockReset();
  });

  it("shows a source that starts", async () => {
    expect(await rotateTo("steam")).toBe(true);
    expect(state).toMatchObject({ screenMode: "steam", activeView: "steam" });
  });

  it("brings the source before back when the next one does not start", async () => {
    vi.mocked(TEMPLATE_SOURCES.steam.autoLoad).mockResolvedValue(undefined);
    await expect(rotateTo("steam")).rejects.toThrow();
    expect(state).toMatchObject({ screenMode: "clock", activeView: "clock" });
    expect(controls.screenModeSelect.value).toBe("clock");
    expect(saveSettings).toHaveBeenCalled();
  });

  it("does so, with the reason, when the switch itself fails", async () => {
    vi.mocked(TEMPLATE_SOURCES.steam.autoLoad).mockRejectedValue(new Error("scene broke"));
    await expect(rotateTo("steam")).rejects.toThrow("scene broke");
    expect(state.screenMode).toBe("clock");
  });

  it("skips a gallery without an image it can show, without a black picture in between", async () => {
    state.lcd = {} as never;
    await expect(rotateTo("gallery")).rejects.toThrow("did not start");
    expect(state.screenMode).toBe("clock");
    expect(renderDiff).not.toHaveBeenCalled();
    vi.mocked(prepareGallery).mockImplementationOnce(async () => {
      galleryState.image = {} as never;
    });
    expect(await rotateTo("gallery")).toBe(true);
    expect(state.screenMode).toBe("gallery");
    expect(renderDiff).toHaveBeenCalledTimes(1);
  });

  it("shows a gallery picked by hand also without an image, unlike the rotation", async () => {
    state.lcd = {} as never;
    await activateMode("gallery");
    expect(state.screenMode).toBe("gallery");
    expect(renderDiff).toHaveBeenCalledTimes(1);
  });

  it("does not take a webpage that still loads for the start of a card", async () => {
    vi.mocked(TEMPLATE_SOURCES.steam.autoLoad).mockResolvedValue(undefined);
    vi.mocked(isWebsiteLoading).mockReturnValue(true);
    await expect(rotateTo("steam")).rejects.toThrow("did not start");
    vi.mocked(isWebsiteLoading).mockReturnValue(false);
  });

  it("skips a webpage that does not open, but not one that a newer load is still opening", async () => {
    // Bug this catches: the display reconnected while the rotation was loading the page. That starts a second load, and
    // the rotation took the end of the first one for a failure.
    vi.mocked(parseWebsiteUrl).mockReturnValue(new URL("https://example.com"));
    await expect(rotateTo("website")).rejects.toThrow("did not start");
    expect(state.screenMode).toBe("clock");
    vi.mocked(isWebsiteLoading).mockReturnValueOnce(true);
    expect(await rotateTo("website")).toBe(true);
    expect(state.screenMode).toBe("website");
  });

  it("needs nothing to be loaded for the test pattern", async () => {
    expect(await rotateTo("test")).toBe(true);
  });

  it.each([
    ["starts", () => Promise.resolve()],
    ["fails", () => Promise.reject(new Error("aborted"))],
  ])("leaves the display to a switch that took over while the source %s", async (_name, outcome) => {
    let finish!: () => void;
    vi.mocked(TEMPLATE_SOURCES.steam.autoLoad).mockImplementation(async () => {
      await new Promise<void>((resolve) => (finish = resolve));
      await outcome();
    });
    const rotating = rotateTo("steam");
    await activateMode("rss");
    finish();
    expect(await rotating).toBe(false);
    expect(state).toMatchObject({ screenMode: "rss", activeView: "rss" });
  });
});
