import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { dialog } = vi.hoisted(() => ({
  dialog: { open: false, addEventListener: vi.fn() },
}));

vi.mock("./elements", () => ({
  settingsDialog: dialog,
  logger: { debug: vi.fn(), info: vi.fn(), notice: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("./trayModes", () => ({ getAvailableModes: vi.fn() }));

import { logger } from "./elements";
import { restartSourceSwitcher, wireSourceSwitcher } from "./sourceSwitcher";
import { switcherState } from "./switcherState";
import { websiteState } from "./websiteState";
import { state } from "./state";
import { getAvailableModes } from "./trayModes";
import { switcherIntervalMs, SWITCHER_WAIT_RECHECK_MS } from "../shared/content/sourceSwitcher";
import { mediaplayerState } from "../sources/mediaplayer/options/state";

const INTERVAL = switcherIntervalMs(1);
const activate = vi.fn();

/** Everything ready for a switch: enabled, a display connected, two usable sources. */
function readyToSwitch(): void {
  Object.assign(switcherState, {
    enabled: true,
    intervalMin: 1,
    order: ["openrouter", "weather"],
  });
  Object.assign(state, {
    screenMode: "openrouter",
    lcd: {},
    sendLoop: null,
  });
  vi.mocked(getAvailableModes).mockReturnValue(["test", "openrouter", "weather"]);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  dialog.open = false;
  websiteState.setupOpen = false;
  state.editorOpen = false;
  activate.mockResolvedValue(true);
  readyToSwitch();
  wireSourceSwitcher(activate);
});

afterEach(() => {
  Object.assign(mediaplayerState, { priority: false, playing: false });
  switcherState.enabled = false;
  restartSourceSwitcher();
  vi.useRealTimers();
});

describe("wireSourceSwitcher", () => {
  it("restarts the countdown when the settings dialog closes", () => {
    expect(dialog.addEventListener).toHaveBeenCalledWith("close", restartSourceSwitcher);
  });
});

describe("restartSourceSwitcher", () => {
  it("arms one timer when the switcher is on", async () => {
    restartSourceSwitcher();
    await vi.advanceTimersByTimeAsync(INTERVAL - 1);
    expect(activate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(activate).toHaveBeenCalledTimes(1);
  });

  it("arms nothing when the switcher is off", async () => {
    switcherState.enabled = false;
    restartSourceSwitcher();
    await vi.advanceTimersByTimeAsync(INTERVAL * 3);
    expect(activate).not.toHaveBeenCalled();
  });

  it("replaces a running countdown instead of adding a second one", async () => {
    restartSourceSwitcher();
    await vi.advanceTimersByTimeAsync(INTERVAL / 2);
    restartSourceSwitcher();
    await vi.advanceTimersByTimeAsync(INTERVAL / 2);
    expect(activate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(INTERVAL / 2);
    expect(activate).toHaveBeenCalledTimes(1);
  });
});

describe("a switch", () => {
  // When the next countdown starts is checked exactly in "counts the next interval from the moment the new content is settled".
  it("goes to the next source", async () => {
    restartSourceSwitcher();
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(activate).toHaveBeenCalledTimes(1);
    expect(activate).toHaveBeenCalledWith("weather");
    expect(logger.info).toHaveBeenCalledTimes(1);
  });

  it("waits for a running transfer, but only up to the limit", async () => {
    state.sendLoop = { isBusy: true } as never;
    restartSourceSwitcher();
    // The timer fires, the transfer is busy: re-check later instead of switching.
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(activate).not.toHaveBeenCalled();
    state.sendLoop = null;
    await vi.advanceTimersByTimeAsync(SWITCHER_WAIT_RECHECK_MS);
    expect(activate).toHaveBeenCalledTimes(1);
  });

  it("stands still while the Media Player priority holds the display, and counts again afterwards", async () => {
    Object.assign(mediaplayerState, { priority: true, playing: true });
    restartSourceSwitcher();
    await vi.advanceTimersByTimeAsync(INTERVAL * 3);
    expect(activate).not.toHaveBeenCalled();
    mediaplayerState.playing = false;
    restartSourceSwitcher();
    await vi.advanceTimersByTimeAsync(INTERVAL - 1);
    expect(activate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(activate).toHaveBeenCalledTimes(1);
  });

  it("stops a countdown that is already running when the playback starts", async () => {
    restartSourceSwitcher();
    await vi.advanceTimersByTimeAsync(INTERVAL / 2);
    Object.assign(mediaplayerState, { priority: true, playing: true });
    await vi.advanceTimersByTimeAsync(INTERVAL * 3);
    expect(activate).not.toHaveBeenCalled();
  });

  it("rotates while media plays when the option is off", async () => {
    Object.assign(mediaplayerState, { priority: false, playing: true });
    restartSourceSwitcher();
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(activate).toHaveBeenCalledTimes(1);
  });

  it("waits while the settings dialog is open", async () => {
    dialog.open = true;
    restartSourceSwitcher();
    await vi.advanceTimersByTimeAsync(INTERVAL + SWITCHER_WAIT_RECHECK_MS * 2);
    expect(activate).not.toHaveBeenCalled();
    dialog.open = false;
    await vi.advanceTimersByTimeAsync(SWITCHER_WAIT_RECHECK_MS);
    expect(activate).toHaveBeenCalledTimes(1);
  });

  it("waits while the website's setup window is open: leaving the website would close it", async () => {
    websiteState.setupOpen = true;
    restartSourceSwitcher();
    await vi.advanceTimersByTimeAsync(INTERVAL + SWITCHER_WAIT_RECHECK_MS * 2);
    expect(activate).not.toHaveBeenCalled();
    websiteState.setupOpen = false;
    await vi.advanceTimersByTimeAsync(SWITCHER_WAIT_RECHECK_MS);
    expect(activate).toHaveBeenCalledTimes(1);
  });

  it("waits while the editor of a source is open: its picture of the display must not change", async () => {
    state.editorOpen = true;
    restartSourceSwitcher();
    await vi.advanceTimersByTimeAsync(INTERVAL + SWITCHER_WAIT_RECHECK_MS * 2);
    expect(activate).not.toHaveBeenCalled();
    state.editorOpen = false;
    await vi.advanceTimersByTimeAsync(SWITCHER_WAIT_RECHECK_MS);
    expect(activate).toHaveBeenCalledTimes(1);
  });

  it("waits while no display is connected", async () => {
    state.lcd = null;
    restartSourceSwitcher();
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(activate).not.toHaveBeenCalled();
  });

  it("does not switch with fewer than two usable sources, but keeps counting", async () => {
    vi.mocked(getAvailableModes).mockReturnValue(["test", "openrouter"]);
    restartSourceSwitcher();
    await vi.advanceTimersByTimeAsync(INTERVAL * 2);
    expect(activate).not.toHaveBeenCalled();
    vi.mocked(getAvailableModes).mockReturnValue(["test", "openrouter", "weather"]);
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(activate).toHaveBeenCalledTimes(1);
  });

  it("stops quietly when the switcher was turned off without a restart", async () => {
    restartSourceSwitcher();
    switcherState.enabled = false;
    await vi.advanceTimersByTimeAsync(INTERVAL * 3);
    expect(activate).not.toHaveBeenCalled();
  });
});

describe("before the mode switch is wired", () => {
  it("arms nothing", async () => {
    vi.resetModules();
    const fresh = await import("./sourceSwitcher");
    const { switcherState: freshSwitcher } = await import("./switcherState");
    Object.assign(freshSwitcher, { enabled: true, intervalMin: 1, order: ["openrouter", "weather"] });
    fresh.restartSourceSwitcher();
    expect(vi.getTimerCount()).toBe(0);
  });
});
