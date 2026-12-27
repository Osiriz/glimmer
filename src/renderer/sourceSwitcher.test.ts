import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { dialog } = vi.hoisted(() => ({
  dialog: { open: false, addEventListener: vi.fn() },
}));

vi.mock("./elements", () => ({
  settingsDialog: dialog,
  logger: { debug: vi.fn(), info: vi.fn(), notice: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("./trayModes", () => ({ getAvailableModes: vi.fn() }));
vi.mock("./website", () => ({ VIEW_SETTLE_MS: 1000 }));

import { logger } from "./elements";
import { restartSourceSwitcher, wireSourceSwitcher } from "./sourceSwitcher";
import { switcherState } from "./switcherState";
import { websiteState } from "./websiteState";
import { state } from "./state";
import { getAvailableModes } from "./trayModes";
import {
  switcherIntervalMs,
  SWITCHER_SETTLE_MAX_MS,
  SWITCHER_WAIT_RECHECK_MS,
} from "../shared/content/sourceSwitcher";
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
  activate.mockResolvedValue(undefined);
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

  it("does not claim a switch to a source that could not be started", async () => {
    const lines: string[] = [];
    for (const opened of [true, false]) {
      activate.mockImplementationOnce((mode) => {
        Object.assign(state, { screenMode: mode, activeView: opened ? mode : null });
        return Promise.resolve();
      });
      restartSourceSwitcher();
      await vi.advanceTimersByTimeAsync(INTERVAL);
      lines.push(String(vi.mocked(logger.info).mock.calls.at(-1)?.[0]));
    }
    vi.mocked(getAvailableModes).mockReturnValue(["openrouter", "gallery"]);
    switcherState.order = ["openrouter", "gallery"];
    restartSourceSwitcher();
    await vi.advanceTimersByTimeAsync(INTERVAL);
    lines.push(String(vi.mocked(logger.info).mock.calls.at(-1)?.[0]));
    // The gallery is no view: nothing has to be loaded for it.
    expect(lines[0]).not.toBe(lines[1]);
    expect(lines[2]).toBe(lines[0]!.replace("weather", "gallery"));
  });

  it("logs a failing switch and carries on", async () => {
    activate.mockRejectedValueOnce(new Error("view failed"));
    restartSourceSwitcher();
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(activate).toHaveBeenCalledTimes(2);
  });

  it("ends quietly when the user changed something during the switch", async () => {
    const gate: { release?: () => void } = {};
    activate.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        gate.release = resolve;
      }),
    );
    restartSourceSwitcher();
    await vi.advanceTimersByTimeAsync(INTERVAL);
    switcherState.enabled = false;
    restartSourceSwitcher();
    gate.release?.();
    await vi.advanceTimersByTimeAsync(INTERVAL * 3);
    expect(activate).toHaveBeenCalledTimes(1);
  });

  it("stops quietly when the switcher was turned off without a restart", async () => {
    restartSourceSwitcher();
    switcherState.enabled = false;
    await vi.advanceTimersByTimeAsync(INTERVAL * 3);
    expect(activate).not.toHaveBeenCalled();
  });
});

describe("the timer and the settle time", () => {
  it("keeps no timer when the switcher is off or the rotation is suspended", () => {
    switcherState.enabled = false;
    restartSourceSwitcher();
    expect(vi.getTimerCount()).toBe(0);
    switcherState.enabled = true;
    Object.assign(mediaplayerState, { priority: true, playing: true });
    restartSourceSwitcher();
    expect(vi.getTimerCount()).toBe(0);
    Object.assign(mediaplayerState, { priority: false, playing: false });
    restartSourceSwitcher();
    expect(vi.getTimerCount()).toBe(1);
  });

  it("counts the next interval from the moment the new content is settled", async () => {
    restartSourceSwitcher();
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(activate).toHaveBeenCalledTimes(1);
    // The view settle time (1 s in this test) plus one second pass before the countdown starts.
    await vi.advanceTimersByTimeAsync(2000 + INTERVAL - 1);
    expect(activate).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(activate).toHaveBeenCalledTimes(2);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("holds the countdown back until a running transfer ends", async () => {
    restartSourceSwitcher();
    await vi.advanceTimersByTimeAsync(INTERVAL);
    state.sendLoop = { isBusy: true } as never;
    await vi.advanceTimersByTimeAsync(2500);
    state.sendLoop = null;
    // The wait looks again once a second: the transfer is seen to be over at 3 s after the switch.
    await vi.advanceTimersByTimeAsync(500 + INTERVAL - 1);
    expect(activate).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(activate).toHaveBeenCalledTimes(2);
  });

  it("stops waiting for a transfer at the limit", async () => {
    restartSourceSwitcher();
    await vi.advanceTimersByTimeAsync(INTERVAL);
    state.sendLoop = { isBusy: true } as never;
    await vi.advanceTimersByTimeAsync(2000 + SWITCHER_SETTLE_MAX_MS + INTERVAL - 1);
    expect(activate).toHaveBeenCalledTimes(1);
    // The transfer is still going on; only the countdown has run out, now it is over.
    state.sendLoop = null;
    await vi.advanceTimersByTimeAsync(1);
    expect(activate).toHaveBeenCalledTimes(2);
  });

  it("arms the next countdown only once when the user restarts it during a switch", async () => {
    const gate: { release?: () => void } = {};
    activate.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        gate.release = resolve;
      }),
    );
    restartSourceSwitcher();
    await vi.advanceTimersByTimeAsync(INTERVAL);
    // The user changes a setting while the switch is running: the restart arms the next countdown.
    restartSourceSwitcher();
    gate.release?.();
    await vi.advanceTimersByTimeAsync(INTERVAL + 2000);
    expect(activate).toHaveBeenCalledTimes(2);
  });

  it("neither switches nor reports a failure before the mode switch is wired", async () => {
    vi.resetModules();
    const fresh = await import("./sourceSwitcher");
    const freshState = (await import("./state")).state;
    const freshModes = await import("./trayModes");
    const freshElements = await import("./elements");
    const { switcherState: freshSwitcher } = await import("./switcherState");
    Object.assign(freshSwitcher, { enabled: true, intervalMin: 1, order: ["openrouter", "weather"] });
    Object.assign(freshState, {
      screenMode: "openrouter",
      lcd: {},
      sendLoop: null,
    });
    vi.mocked(freshModes.getAvailableModes).mockReturnValue(["test", "openrouter", "weather"]);
    fresh.restartSourceSwitcher();
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(freshElements.logger.warn).not.toHaveBeenCalled();
    expect(freshElements.logger.info).not.toHaveBeenCalled();
    freshSwitcher.enabled = false;
    fresh.restartSourceSwitcher();
  });
});
