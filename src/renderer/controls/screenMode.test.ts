import { beforeEach, describe, expect, it, vi } from "vitest";

const { controls } = vi.hoisted(() => {
  /** Minimal stand-in for a DOM control that can fire events. */
  class FakeControl extends EventTarget {
    value = "";
    setCustomValidity = vi.fn();
  }
  return {
    controls: {
      screenModeSelect: new FakeControl(),
      websiteForm: new FakeControl(),
      websiteUrlInput: new FakeControl(),
      websiteSetupBtn: new FakeControl(),
    },
  };
});

vi.mock("../elements", () => ({
  ...controls,
  logger: { debug: vi.fn(), info: vi.fn(), notice: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../contentSwitch", () => ({
  activateMode: vi.fn(() => Promise.resolve()),
  rotateTo: vi.fn(),
  selectScreenMode: vi.fn(() => Promise.resolve()),
}));
vi.mock("../../sources/mediaplayer/options/priority", () => ({
  applyMediaplayerPriority: vi.fn(),
  wireMediaplayerPriority: vi.fn(),
}));
vi.mock("../sourceSwitcher", () => ({ restartSourceSwitcher: vi.fn(), wireSourceSwitcher: vi.fn() }));
vi.mock("../../sources/customapi/options/options", () => ({ onOwnCardShown: vi.fn() }));
vi.mock("../templateSources", async () => {
  const { TEMPLATE_MODES: modes } = await import("../../shared/settings");
  return { TEMPLATE_SOURCES: Object.fromEntries(modes.map((mode) => [mode, { wire: vi.fn() }])) };
});
vi.mock("../trayModes", () => ({ wireTrayModes: vi.fn() }));
vi.mock("../website", () => ({
  loadWebsite: vi.fn(),
  setupWebsite: vi.fn(() => Promise.resolve()),
}));

import { TEMPLATE_MODES } from "../../shared/settings";
import { onOwnCardShown } from "../../sources/customapi/options/options";
import {
  applyMediaplayerPriority,
  wireMediaplayerPriority,
} from "../../sources/mediaplayer/options/priority";
import { holdContent, releaseContent } from "../contentHold";
import { activateMode, rotateTo, selectScreenMode } from "../contentSwitch";
import { logger } from "../elements";
import { restartSourceSwitcher, wireSourceSwitcher } from "../sourceSwitcher";
import { state } from "../state";
import { TEMPLATE_SOURCES } from "../templateSources";
import { wireTrayModes } from "../trayModes";
import { loadWebsite, setupWebsite } from "../website";
import { wireScreenModeControls } from "./screenMode";

/** Let pending promises finish. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("wireScreenModeControls", () => {
  wireScreenModeControls();
  const wiredTray = vi.mocked(wireTrayModes).mock.calls[0]![0];
  const wiredSources = TEMPLATE_MODES.filter(
    (mode) => vi.mocked(TEMPLATE_SOURCES[mode].wire).mock.calls.length === 1,
  );
  const wired = {
    ownCard: vi.mocked(onOwnCardShown).mock.calls[0]?.[0],
    priority: vi.mocked(wireMediaplayerPriority).mock.calls[0]?.[0],
    switcher: vi.mocked(wireSourceSwitcher).mock.calls[0]?.[0],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    state.screenMode = "test";
  });

  it("wires every template source and hands on how the content is switched", () => {
    expect(wiredSources).toEqual([...TEMPLATE_MODES]);
    // Only the switcher goes back to the source before when one does not start.
    expect(wired).toEqual({ ownCard: activateMode, priority: activateMode, switcher: rotateTo });
  });

  it("switches the mode when the select changes and restarts the switcher countdown", async () => {
    controls.screenModeSelect.dispatchEvent(new Event("change"));
    await settle();
    expect(selectScreenMode).toHaveBeenCalledTimes(1);
    expect(restartSourceSwitcher).toHaveBeenCalledTimes(1);
  });

  it("logs a failing mode switch", async () => {
    vi.mocked(selectScreenMode).mockRejectedValueOnce(new Error("ui broke"));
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

  it("lets the tray menu activate a mode and restarts the countdown", () => {
    wiredTray("gallery");
    expect(activateMode).toHaveBeenCalledWith("gallery");
    expect(restartSourceSwitcher).toHaveBeenCalledTimes(1);
  });

  it("closes the open editor for another mode from the tray, not for the one on the display", () => {
    state.screenMode = "clock";
    const close = vi.fn(releaseContent);
    holdContent(close);
    wiredTray("clock");
    expect(close).not.toHaveBeenCalled();
    wiredTray("gallery");
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("logs a failing tray switch", async () => {
    vi.mocked(activateMode).mockRejectedValueOnce(new Error("broke"));
    wiredTray("gallery");
    await settle();
    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});
