import { beforeEach, describe, expect, it, vi } from "vitest";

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
      websiteForm: new FakeControl(),
      websiteUrlInput: new FakeControl(),
      websiteSetupBtn: new FakeControl(),
    },
    bridges: { websiteCapture: { clear: vi.fn() } },
  };
});

vi.mock("../elements", () => ({
  ...controls,
  ...bridges,
  logger: { debug: vi.fn(), info: vi.fn(), notice: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../gallery", () => ({
  prepareGallery: vi.fn(() => Promise.resolve()),
  resetGalleryPlayback: vi.fn(),
}));
vi.mock("../scene", () => ({
  drawClock: vi.fn(),
  ensureScene: vi.fn(),
  prepareWebsiteScene: vi.fn(),
  renderDiff: vi.fn(),
  resetPixelDiff: vi.fn(),
  resetScene: vi.fn(),
}));
vi.mock("../settings", () => ({ applyScreenModeUi: vi.fn(), saveSettings: vi.fn() }));
vi.mock("../../sources/mediaplayer/options/priority", () => ({
  applyMediaplayerPriority: vi.fn(),
  wireMediaplayerPriority: vi.fn(),
}));
vi.mock("../sourceSwitcher", () => ({ restartSourceSwitcher: vi.fn(), wireSourceSwitcher: vi.fn() }));
vi.mock("../../sources/customapi/options/options", () => ({ onOwnCardShown: vi.fn() }));
vi.mock("../../sourcekit/options/templateCard", () => ({ setCardConnected: vi.fn() }));
vi.mock("../templateSources", () => ({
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
      "customapi",
      "mediaplayer",
      "clock",
    ].map((mode) => [mode, { autoLoad: vi.fn(() => Promise.resolve()), wire: vi.fn() }]),
  ),
}));
const stopped = vi.hoisted(() => vi.fn());
vi.mock("../../sourcekit/options/cardBridge", () => ({
  cardBridge: (mode: string) => ({ stop: () => stopped(mode) }),
}));
vi.mock("../trayModes", () => ({ wireTrayModes: vi.fn() }));
vi.mock("../website", () => ({
  cancelWebsiteRetry: vi.fn(),
  endCardHold: vi.fn(),
  holdDeviceFrames: vi.fn(),
  loadWebsite: vi.fn(),
  loadWebsiteUrl: vi.fn(() => Promise.resolve()),
  parseWebsiteUrl: vi.fn(),
  setupWebsite: vi.fn(() => Promise.resolve()),
}));

import { BuiltInModeSchema, TEMPLATE_MODES } from "../../shared/settings";
import { onOwnCardShown } from "../../sources/customapi/options/options";
import { customapiState } from "../../sources/customapi/options/state";
import { ownCard } from "../../sources/customapi/testData";
import { logger } from "../elements";
import { prepareGallery, resetGalleryPlayback } from "../gallery";
import {
  drawClock,
  ensureScene,
  prepareWebsiteScene,
  renderDiff,
  resetPixelDiff,
  resetScene,
} from "../scene";
import { applyScreenModeUi, saveSettings } from "../settings";
import {
  applyMediaplayerPriority,
  wireMediaplayerPriority,
} from "../../sources/mediaplayer/options/priority";
import { holdContent, releaseContent } from "../contentHold";
import { restartSourceSwitcher, wireSourceSwitcher } from "../sourceSwitcher";
import { state } from "../state";
import { setCardConnected } from "../../sourcekit/options/templateCard";
import { TEMPLATE_SOURCES } from "../templateSources";
import { wireTrayModes } from "../trayModes";
import {
  cancelWebsiteRetry,
  endCardHold,
  holdDeviceFrames,
  loadWebsite,
  loadWebsiteUrl,
  parseWebsiteUrl,
  setupWebsite,
} from "../website";
import { selectScreenMode, wireScreenModeControls } from "./screenMode";

/** The card sources with a mode of their own. */
const BUILT_IN_CARDS = BuiltInModeSchema.exclude(["test", "website", "gallery"]).options;

/** Let pending promises finish. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(state, { screenMode: "test", websiteLoaded: true, lcd: null });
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
    expect(state.websiteLoaded).toBe(false);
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
      state.screenMode = "clock";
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
    expect(state.websiteLoaded).toBe(false);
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
    expect(state.websiteLoaded).toBe(false);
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

describe("wireScreenModeControls", () => {
  wireScreenModeControls();
  const wiredSwitcher = vi.mocked(wireSourceSwitcher).mock.calls[0]?.[0];
  const wiredTray = vi.mocked(wireTrayModes).mock.calls[0]?.[0];
  const wiredOwnCards = vi.mocked(onOwnCardShown).mock.calls[0]?.[0];
  const wiredPriority = vi.mocked(wireMediaplayerPriority).mock.calls[0]?.[0];

  it("wires every template source and hands the activation to the switcher and the tray", () => {
    expect(wiredSwitcher).toBeTypeOf("function");
    // The Media Player priority switches modes through the very same activation.
    expect(wiredPriority).toBe(wiredSwitcher);
    expect(wiredTray).toBeTypeOf("function");
  });

  it("shows the clock in place of an own card that was deleted meanwhile", async () => {
    customapiState.cards = [];
    state.screenMode = "rss";
    await wiredPriority?.("customapi:main");
    expect(controls.screenModeSelect.value).toBe("clock");
  });

  it("shows an own card that was just saved like a choice in the dropdown", async () => {
    customapiState.cards = [ownCard("main", "Solar")];
    await wiredOwnCards?.("customapi:main");
    expect(controls.screenModeSelect.value).toBe("customapi:main");
    expect(applyScreenModeUi).toHaveBeenCalledTimes(1);
  });

  it("switches the mode when the select changes and restarts the switcher countdown", async () => {
    controls.screenModeSelect.dispatchEvent(new Event("change"));
    await settle();
    expect(applyScreenModeUi).toHaveBeenCalledTimes(1);
    expect(restartSourceSwitcher).toHaveBeenCalledTimes(1);
  });

  it("logs a failing mode switch", async () => {
    vi.mocked(applyScreenModeUi).mockImplementationOnce(() => {
      throw new Error("ui broke");
    });
    controls.screenModeSelect.dispatchEvent(new Event("change"));
    await settle();
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it("loads the website on submit", () => {
    const event = new Event("submit");
    controls.websiteForm.dispatchEvent(event);
    expect(loadWebsite).toHaveBeenCalledWith(event);
  });

  it("opens the setup window on a click of Set up page, then lets the priority and the switcher catch up", async () => {
    controls.websiteSetupBtn.dispatchEvent(new Event("click"));
    expect(setupWebsite).toHaveBeenCalledTimes(1);
    expect(applyMediaplayerPriority).not.toHaveBeenCalled();
    await settle();
    expect(applyMediaplayerPriority).toHaveBeenCalledTimes(1);
    expect(restartSourceSwitcher).toHaveBeenCalledTimes(1);
  });

  it("lets the priority and the switcher catch up when the editor of a source is closed", () => {
    holdContent(vi.fn());
    expect(applyMediaplayerPriority).not.toHaveBeenCalled();
    releaseContent();
    expect(applyMediaplayerPriority).toHaveBeenCalledTimes(1);
    expect(restartSourceSwitcher).toHaveBeenCalledTimes(1);
  });

  it("logs a setup that failed unexpectedly and still lets the priority and the switcher catch up", async () => {
    vi.mocked(setupWebsite).mockRejectedValueOnce(new Error("scene broke"));
    controls.websiteSetupBtn.dispatchEvent(new Event("click"));
    await settle();
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining("scene broke"));
    expect(applyMediaplayerPriority).toHaveBeenCalledTimes(1);
    expect(restartSourceSwitcher).toHaveBeenCalledTimes(1);
  });

  it("clears the URL complaint while typing", () => {
    controls.websiteUrlInput.dispatchEvent(new Event("input"));
    expect(controls.websiteUrlInput.setCustomValidity).toHaveBeenCalledWith("");
  });

  describe("activating a mode (switcher and tray menu)", () => {
    it("does nothing for the mode that is already active", async () => {
      await wiredSwitcher?.("test");
      expect(applyScreenModeUi).not.toHaveBeenCalled();
    });

    it("selects the mode in the dropdown, starts its content and saves", async () => {
      state.screenMode = "test";
      vi.mocked(applyScreenModeUi).mockImplementationOnce(() => {
        state.screenMode = "openrouter";
      });
      await wiredSwitcher?.("openrouter");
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
      await wiredSwitcher?.("website");
      expect(loadWebsiteUrl).toHaveBeenCalledWith(url);
    });

    it("skips the load when the saved website address is invalid", async () => {
      vi.mocked(parseWebsiteUrl).mockReturnValue(null);
      vi.mocked(applyScreenModeUi).mockImplementationOnce(() => {
        state.screenMode = "website";
      });
      await wiredSwitcher?.("website");
      expect(loadWebsiteUrl).not.toHaveBeenCalled();
    });

    it("lets the tray menu activate a mode and restarts the countdown", async () => {
      vi.mocked(applyScreenModeUi).mockImplementationOnce(() => {
        state.screenMode = "gallery";
      });
      wiredTray?.("gallery");
      await settle();
      expect(prepareGallery).toHaveBeenCalledTimes(1);
      expect(restartSourceSwitcher).toHaveBeenCalledTimes(1);
    });

    it("closes the open editor for another mode from the tray, not for the one on the display", async () => {
      state.screenMode = "clock";
      const close = vi.fn(releaseContent);
      holdContent(close);
      wiredTray?.(state.screenMode);
      expect(close).not.toHaveBeenCalled();
      wiredTray?.("gallery");
      expect(close).toHaveBeenCalledTimes(1);
      await settle();
    });

    it("logs a failing tray switch", async () => {
      vi.mocked(applyScreenModeUi).mockImplementationOnce(() => {
        throw new Error("broke");
      });
      wiredTray?.("gallery");
      await settle();
      expect(logger.error).toHaveBeenCalledTimes(1);
    });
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

describe("activating a mode, details", () => {
  // Wired by the describe block above, whose body ran at collection time.
  const activate = vi.mocked(wireSourceSwitcher).mock.calls[0]?.[0];

  it("prepares the website as the caller loads it next: the old image stays, the focus does not move", async () => {
    state.screenMode = "test";
    state.lcd = {} as never;
    vi.mocked(parseWebsiteUrl).mockReturnValue(new URL("https://example.com"));
    vi.mocked(applyScreenModeUi).mockImplementationOnce(() => {
      state.screenMode = "website";
    });
    await activate?.("website");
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
    await activate?.("steam");
    expect(loadWebsiteUrl).not.toHaveBeenCalled();
  });
});
