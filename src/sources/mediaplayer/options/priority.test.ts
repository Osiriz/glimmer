import { beforeEach, describe, expect, it, vi } from "vitest";

const { controls, bridge, dialog, logger } = vi.hoisted(() => {
  /** Minimal stand-in for a DOM control that can fire events. */
  class FakeControl extends EventTarget {
    checked = false;
    open = false;
  }
  return {
    controls: { mediaplayerPriorityCheckbox: new FakeControl() },
    dialog: new FakeControl(),
    bridge: { watch: vi.fn(), onPlaying: vi.fn() },
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  };
});

vi.mock("./elements", () => controls);
vi.mock("./bridge", () => ({ mediaplayer: bridge }));
vi.mock("../../../renderer/elements", () => ({ settingsDialog: dialog, logger }));
vi.mock("../../../renderer/settings", () => ({ saveSettings: vi.fn() }));
vi.mock("../../../renderer/sourceSwitcher", () => ({ restartSourceSwitcher: vi.fn() }));

import { applyMediaplayerPriority, showMediaplayerPriority, wireMediaplayerPriority } from "./priority";
import { saveSettings } from "../../../renderer/settings";
import { restartSourceSwitcher } from "../../../renderer/sourceSwitcher";
import { websiteState } from "../../../renderer/websiteState";
import { state } from "../../../renderer/state";
import { mediaplayerState } from "./state";

const checkbox = controls.mediaplayerPriorityCheckbox;
const activate = vi.fn();

/**
 * Let a pending promise chain run.
 * @returns a promise that resolves after the microtasks
 */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** The state as it is after a playback ended and the display is back where it was. */
function endPlayback(): void {
  mediaplayerState.playing = false;
  state.screenMode = "mediaplayer";
  applyMediaplayerPriority();
  state.screenMode = "clock";
}

/**
 * Turn the option on or off and read what was logged.
 * @param on the new state of the checkbox
 * @returns the message of the last info line
 */
function turn(on: boolean): string {
  logger.info.mockClear();
  checkbox.checked = on;
  checkbox.dispatchEvent(new Event("change"));
  return String(logger.info.mock.calls.at(-1)?.[0]);
}

beforeEach(() => {
  vi.clearAllMocks();
  activate.mockImplementation((mode: string) => {
    state.screenMode = mode as never;
    return Promise.resolve();
  });
  Object.assign(state, { lcd: {} });
  Object.assign(mediaplayerState, { priority: true, playing: false });
  // Whatever an earlier test left in the module's memory.
  endPlayback();
  vi.clearAllMocks();
  dialog.open = false;
  websiteState.setupOpen = false;
  state.editorOpen = false;
  checkbox.checked = false;
  state.screenMode = "openrouter";
});

describe("before it is wired", () => {
  it("switches nothing", async () => {
    vi.resetModules();
    const fresh = await import("./priority");
    const freshState = (await import("../../../renderer/state")).state;
    const freshElements = await import("../../../renderer/elements");
    Object.assign(freshState, {
      lcd: {},
      screenMode: "openrouter",
    });
    Object.assign((await import("./state")).mediaplayerState, { priority: true, playing: true });
    // Everything asks for the switch; only the missing wiring holds it back (a call of the missing switch would throw).
    expect(() => fresh.applyMediaplayerPriority()).not.toThrow();
    expect(freshElements.logger.info).not.toHaveBeenCalled();
    expect(freshState.screenMode).toBe("openrouter");
  });
});

describe("wired", () => {
  wireMediaplayerPriority(activate);
  const onPlaying = bridge.onPlaying.mock.calls[0]![0] as (playing: boolean) => void;

  it("shows the saved option and tells the main process whether to listen", () => {
    mediaplayerState.priority = true;
    showMediaplayerPriority();
    expect(checkbox.checked).toBe(true);
    expect(bridge.watch).toHaveBeenCalledWith(true);
    mediaplayerState.priority = false;
    showMediaplayerPriority();
    expect(checkbox.checked).toBe(false);
    expect(bridge.watch).toHaveBeenLastCalledWith(false);
  });

  it("switches to the Media Player when media starts and back when it ended", async () => {
    onPlaying(true);
    expect(activate).toHaveBeenCalledWith("mediaplayer");
    expect(restartSourceSwitcher).toHaveBeenCalledTimes(1);
    await settle();
    onPlaying(false);
    expect(activate).toHaveBeenLastCalledWith("openrouter");
    expect(restartSourceSwitcher).toHaveBeenCalledTimes(2);
    expect(mediaplayerState.playing).toBe(false);
    expect(logger.info).toHaveBeenCalledWith(expect.stringMatching(/\S/));
  });

  it("does nothing when the option is off", () => {
    mediaplayerState.priority = false;
    onPlaying(true);
    expect(activate).not.toHaveBeenCalled();
    expect(mediaplayerState.playing).toBe(true);
    expect(restartSourceSwitcher).toHaveBeenCalledTimes(1);
  });

  it("waits without a display and takes over when it connects", () => {
    state.lcd = null as never;
    onPlaying(true);
    expect(activate).not.toHaveBeenCalled();
    state.lcd = {} as never;
    applyMediaplayerPriority();
    expect(activate).toHaveBeenCalledWith("mediaplayer");
  });

  it("waits while the settings dialog is open and takes over when it closes", () => {
    dialog.open = true;
    onPlaying(true);
    expect(activate).not.toHaveBeenCalled();
    dialog.open = false;
    dialog.dispatchEvent(new Event("close"));
    expect(activate).toHaveBeenCalledWith("mediaplayer");
  });

  it("waits while the website's setup window is open and takes over when asked again afterwards", () => {
    websiteState.setupOpen = true;
    onPlaying(true);
    expect(activate).not.toHaveBeenCalled();
    websiteState.setupOpen = false;
    applyMediaplayerPriority();
    expect(activate).toHaveBeenCalledWith("mediaplayer");
  });

  it("waits while the editor of a source is open", () => {
    state.editorOpen = true;
    onPlaying(true);
    expect(activate).not.toHaveBeenCalled();
    state.editorOpen = false;
    applyMediaplayerPriority();
    expect(activate).toHaveBeenCalledWith("mediaplayer");
  });

  it("logs a switch that failed and carries on", async () => {
    activate.mockRejectedValueOnce(new Error("view failed"));
    onPlaying(true);
    await settle();
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/\S/));
  });

  it("saves the option, tells the main process and gives the display back when it is turned off", () => {
    onPlaying(true);
    activate.mockClear();
    checkbox.checked = false;
    checkbox.dispatchEvent(new Event("change"));
    expect(mediaplayerState.priority).toBe(false);
    expect(mediaplayerState.playing).toBe(false);
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(bridge.watch).toHaveBeenCalledWith(false);
    expect(activate).toHaveBeenCalledWith("openrouter");
    expect(restartSourceSwitcher).toHaveBeenCalled();
  });

  it("turns on without switching until the main process reports playback", () => {
    mediaplayerState.priority = false;
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change"));
    expect(mediaplayerState.priority).toBe(true);
    expect(bridge.watch).toHaveBeenCalledWith(true);
    expect(activate).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith(expect.stringMatching(/\S/));
  });

  it("logs turning the option on and off with different messages", () => {
    const on = turn(true);
    const off = turn(false);
    expect(on).toMatch(/\S/);
    expect(off).toMatch(/\S/);
    expect(on).not.toBe(off);
  });

  it("restarts the source switcher countdown when the option changes", () => {
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change"));
    expect(restartSourceSwitcher).toHaveBeenCalledTimes(1);
  });
});
