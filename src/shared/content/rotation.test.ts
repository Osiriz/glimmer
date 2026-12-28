import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScreenModeSetting } from "../settings";
import { startRotation } from "./rotation";
import type { RotationOptions, RotationSettings } from "./rotation";
import { SWITCHER_SETTLE_MAX_MS, SWITCHER_SETTLE_MS, SWITCHER_WAIT_RECHECK_MS } from "./sourceSwitcher";

const MINUTE = 60_000;
/** A turn: the interval, and the moment the new content gets before the next one is counted. */
const TURN = MINUTE + SWITCHER_SETTLE_MS;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/**
 * A rotation over fake sources and a fake display.
 * @param overrides settings that differ
 * @param options which sources are set up, and whether showing one fails
 * @param options.usable the sources that are set up
 * @param options.failShow whether no source can be started
 * @returns the rotation and its fakes
 */
function setup(
  overrides: Partial<RotationSettings> = {},
  options: { usable?: ScreenModeSetting[]; failShow?: boolean } = {},
) {
  const settings: RotationSettings = {
    switcherEnabled: true,
    switcherIntervalMin: 1,
    switcherOrder: ["clock", "lhm", "rss"],
    ...overrides,
  };
  const conditions = { suspended: false, connected: true, dialogOpen: false, transferBusy: false };
  const sources = {
    current: "clock" as ScreenModeSetting | null,
    usable: vi.fn(async () => options.usable ?? (["clock", "lhm", "rss"] as ScreenModeSetting[])),
    show: vi.fn<RotationOptions["show"]>(async (mode) => {
      if (options.failShow) throw new Error("no key");
      sources.current = mode;
      return true;
    }),
  };
  const log = { info: vi.fn(), warn: vi.fn() };
  const onSwitched = vi.fn();
  const running = startRotation({
    settings: () => settings,
    conditions: () => conditions,
    usable: () => sources.usable(),
    current: () => sources.current,
    show: (mode) => sources.show(mode),
    log,
    onSwitched,
  });
  return { running, settings, conditions, sources, log, onSwitched };
}

describe("startRotation", () => {
  it("shows the next source of the order after every interval, and wraps around", async () => {
    const { running, sources, log, onSwitched } = setup();
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(sources.show).toHaveBeenLastCalledWith("lhm");
    expect(onSwitched).toHaveBeenCalledTimes(1);
    expect(log.info).toHaveBeenLastCalledWith(expect.stringContaining("lhm"));
    await vi.advanceTimersByTimeAsync(TURN);
    expect(sources.show).toHaveBeenLastCalledWith("rss");
    await vi.advanceTimersByTimeAsync(TURN);
    expect(sources.show).toHaveBeenLastCalledWith("clock");
    expect(sources.show).toHaveBeenCalledTimes(3);
    running.stop();
  });

  it("uses the interval of the settings", async () => {
    const { running, sources } = setup({ switcherIntervalMin: 5 });
    await vi.advanceTimersByTimeAsync(4 * MINUTE);
    expect(sources.show).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(sources.show).toHaveBeenCalledTimes(1);
    running.stop();
  });

  it("does nothing while it is turned off", async () => {
    const { sources } = setup({ switcherEnabled: false });
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    expect(sources.show).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("waits while the display is not connected or busy, then switches", async () => {
    const { running, sources, conditions } = setup();
    conditions.connected = false;
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(sources.show).not.toHaveBeenCalled();
    conditions.connected = true;
    conditions.transferBusy = true;
    await vi.advanceTimersByTimeAsync(SWITCHER_WAIT_RECHECK_MS);
    expect(sources.show).not.toHaveBeenCalled();
    conditions.transferBusy = false;
    await vi.advanceTimersByTimeAsync(SWITCHER_WAIT_RECHECK_MS);
    expect(sources.show).toHaveBeenCalledTimes(1);
    running.stop();
  });

  it("skips a source that is not set up", async () => {
    const { running, sources } = setup({}, { usable: ["clock", "rss"] });
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(sources.show).toHaveBeenLastCalledWith("rss");
    running.stop();
  });

  it("does not rotate with fewer than two sources that are set up", async () => {
    const { running, sources } = setup({}, { usable: ["clock"] });
    await vi.advanceTimersByTimeAsync(3 * MINUTE);
    expect(sources.show).not.toHaveBeenCalled();
    running.stop();
  });

  it("starts from the order's first source while nothing is shown", async () => {
    const { running, sources } = setup();
    sources.current = null;
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(sources.show).toHaveBeenLastCalledWith("clock");
    running.stop();
  });

  it("says so, and tries again at the next turn, when a source cannot be started", async () => {
    const { running, sources, log, onSwitched } = setup({}, { failShow: true });
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(onSwitched).not.toHaveBeenCalled();
    expect(sources.show).toHaveBeenCalledTimes(2);
    expect(log.warn).toHaveBeenCalledTimes(2);
    // The reason is in the log.
    expect(log.warn).toHaveBeenLastCalledWith(expect.stringContaining("no key"));
    running.stop();
  });

  it("goes on after a source that cannot be started, names it once, and tries it again a round later", async () => {
    const { running, sources, log } = setup();
    let broken = true;
    sources.show.mockImplementation(async (mode) => {
      if (mode === "lhm" && broken) throw new Error("no key");
      sources.current = mode;
      return true;
    });
    await vi.advanceTimersByTimeAsync(6 * TURN);
    expect(sources.show.mock.calls.map(([mode]) => mode)).toEqual([
      "lhm",
      "rss",
      "clock",
      "lhm",
      "rss",
      "clock",
    ]);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn).toHaveBeenCalledWith(expect.stringMatching(/lhm.*no key/));
    broken = false;
    await vi.advanceTimersByTimeAsync(TURN);
    broken = true;
    await vi.advanceTimersByTimeAsync(3 * TURN);
    expect(log.warn).toHaveBeenCalledTimes(2);
    running.stop();
  });

  it("does not start the source that is shown again after the other one failed", async () => {
    const { running, sources } = setup({}, { usable: ["clock", "rss"], failShow: true });
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(sources.show.mock.calls).toEqual([["rss"], ["rss"]]);
    running.stop();
  });

  it("says so when it cannot tell which sources are set up", async () => {
    const { running, sources, log } = setup();
    sources.usable.mockRejectedValueOnce(new Error("odd"));
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("odd"));
    running.stop();
  });

  it("describes a failure that is no Error too", async () => {
    const { running, sources, log } = setup();
    sources.show.mockRejectedValueOnce("plain text");
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn).toHaveBeenLastCalledWith(expect.stringContaining("plain text"));
    running.stop();
  });

  it("stops the timer, and a rotation that was running does not arm another", async () => {
    const { running, sources } = setup();
    running.stop();
    await vi.advanceTimersByTimeAsync(3 * MINUTE);
    expect(sources.show).not.toHaveBeenCalled();

    const second = setup();
    let release!: (modes: ScreenModeSetting[]) => void;
    second.sources.usable.mockImplementation(
      () =>
        new Promise<ScreenModeSetting[]>((resolve) => {
          release = resolve;
        }),
    );
    await vi.advanceTimersByTimeAsync(MINUTE);
    second.running.stop();
    release(["clock", "lhm"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(second.sources.show).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("arms no other check when it was stopped while a source was starting", async () => {
    const { running, sources } = setup();
    let started!: () => void;
    sources.show.mockImplementationOnce(() => new Promise((resolve) => (started = () => resolve(true))));
    await vi.advanceTimersByTimeAsync(MINUTE);
    running.stop();
    started();
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("ends when it was turned off in the settings meanwhile", async () => {
    const { settings, sources } = setup();
    Object.assign(settings, { switcherEnabled: false });
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(sources.usable).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("waits while the user is setting something up", async () => {
    const { running, conditions, sources } = setup();
    conditions.dialogOpen = true;
    await vi.advanceTimersByTimeAsync(MINUTE + 3 * SWITCHER_WAIT_RECHECK_MS);
    expect(sources.show).not.toHaveBeenCalled();
    conditions.dialogOpen = false;
    await vi.advanceTimersByTimeAsync(SWITCHER_WAIT_RECHECK_MS);
    expect(sources.show).toHaveBeenCalledTimes(1);
    running.stop();
  });

  it("arms nothing while it is suspended, and ends when that happens during the countdown", async () => {
    const { conditions, sources } = setup();
    conditions.suspended = true;
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(sources.show).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    startRotation({
      settings: () => ({ switcherEnabled: true, switcherIntervalMin: 1, switcherOrder: ["clock", "lhm"] }),
      conditions: () => conditions,
      usable: () => ["clock", "lhm"],
      current: () => "clock",
      show: sources.show,
      log: { info: vi.fn(), warn: vi.fn() },
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("claims nothing when another switch took over", async () => {
    const { running, sources, log, onSwitched } = setup();
    sources.show.mockResolvedValueOnce(false);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(sources.show).toHaveBeenCalledTimes(1);
    expect(log.info).not.toHaveBeenCalled();
    expect(log.warn).not.toHaveBeenCalled();
    expect(onSwitched).not.toHaveBeenCalled();
    running.stop();
  });

  it("does without someone to tell about a switch", async () => {
    const show = vi.fn(async () => true);
    const log = { info: vi.fn(), warn: vi.fn() };
    const running = startRotation({
      settings: () => ({ switcherEnabled: true, switcherIntervalMin: 1, switcherOrder: ["clock", "lhm"] }),
      conditions: () => ({ suspended: false, connected: true, dialogOpen: false, transferBusy: false }),
      usable: () => ["clock", "lhm"],
      current: () => "clock",
      show,
      log,
    });
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(show).toHaveBeenCalledWith("lhm");
    expect(log.warn).not.toHaveBeenCalled();
    running.stop();
  });
});

describe("the interval of the next source", () => {
  it("is counted from the moment the content before is settled", async () => {
    const { running, sources } = setup();
    await vi.advanceTimersByTimeAsync(MINUTE);
    await vi.advanceTimersByTimeAsync(TURN - 1);
    expect(sources.show).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(sources.show).toHaveBeenCalledTimes(2);
    running.stop();
  });

  it("is counted from the end of the transfer, looked at once a second", async () => {
    const { running, sources, conditions } = setup();
    await vi.advanceTimersByTimeAsync(MINUTE);
    conditions.transferBusy = true;
    await vi.advanceTimersByTimeAsync(SWITCHER_SETTLE_MS + 500);
    conditions.transferBusy = false;
    await vi.advanceTimersByTimeAsync(500 + MINUTE - 1);
    expect(sources.show).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(sources.show).toHaveBeenCalledTimes(2);
    running.stop();
  });

  it("does not wait for a stuck transfer beyond the limit", async () => {
    const { running, sources, conditions } = setup();
    await vi.advanceTimersByTimeAsync(MINUTE);
    conditions.transferBusy = true;
    await vi.advanceTimersByTimeAsync(SWITCHER_SETTLE_MS + SWITCHER_SETTLE_MAX_MS + MINUTE - 1);
    expect(sources.show).toHaveBeenCalledTimes(1);
    // The transfer is still going on; only the countdown has run out, now it is over.
    conditions.transferBusy = false;
    await vi.advanceTimersByTimeAsync(1);
    expect(sources.show).toHaveBeenCalledTimes(2);
    running.stop();
  });

  it("is not waited for once the rotation was stopped during a transfer", async () => {
    const { running, conditions } = setup();
    await vi.advanceTimersByTimeAsync(MINUTE);
    conditions.transferBusy = true;
    running.stop();
    expect(vi.getTimerCount()).toBe(0);
  });
});
