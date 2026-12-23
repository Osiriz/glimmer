import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../../../src/shared/settings";
import type { AppSettings } from "../../../src/shared/settings";
import { SWITCHER_WAIT_RECHECK_MS } from "../../../src/shared/content/sourceSwitcher";
import type { DisplayState } from "../engine/connectionLifecycle";
import type { SourceControl } from "./sourceManager";
import type { ServerScreenMode } from "./sourceTable";
import { startSwitcher } from "./switcher";

const MINUTE = 60_000;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/**
 * A switcher over fake sources and a fake display.
 * @param overrides settings that differ
 * @param options which sources are set up, and whether showing one fails
 * @returns the switcher and its fakes
 */
function setup(
  overrides: Partial<AppSettings> = {},
  options: { usable?: ServerScreenMode[]; failShow?: boolean } = {},
) {
  const settings: AppSettings = {
    ...DEFAULT_SETTINGS,
    switcherEnabled: true,
    switcherIntervalMin: 1,
    switcherOrder: ["clock", "lhm", "rss"],
    ...overrides,
  };
  const display = { state: "connected" as DisplayState, busy: false };
  const sources = {
    current: "clock" as ServerScreenMode | null,
    usableModes: vi.fn(async () => options.usable ?? (["clock", "lhm", "rss"] as ServerScreenMode[])),
    show: vi.fn(async (mode: ServerScreenMode) => {
      if (options.failShow) throw new Error("no key");
      sources.current = mode;
    }),
  } satisfies SourceControl & { current: ServerScreenMode | null };
  const log = { info: vi.fn(), warn: vi.fn() };
  const onSwitched = vi.fn();
  const running = startSwitcher({ sources, settings: () => settings, display, log, onSwitched });
  return { running, sources, display, log, onSwitched };
}

describe("startSwitcher", () => {
  it("shows the next source of the order after every interval, and wraps around", async () => {
    const { running, sources, log, onSwitched } = setup();
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(sources.show).toHaveBeenLastCalledWith("lhm");
    expect(onSwitched).toHaveBeenCalledTimes(1);
    expect(log.info).toHaveBeenLastCalledWith(expect.stringContaining("lhm"));
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(sources.show).toHaveBeenLastCalledWith("rss");
    await vi.advanceTimersByTimeAsync(MINUTE);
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
    const { running, sources, display } = setup();
    display.state = "missing";
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(sources.show).not.toHaveBeenCalled();
    display.state = "connected";
    display.busy = true;
    await vi.advanceTimersByTimeAsync(SWITCHER_WAIT_RECHECK_MS);
    expect(sources.show).not.toHaveBeenCalled();
    display.busy = false;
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
    });
    await vi.advanceTimersByTimeAsync(6 * MINUTE);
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
    await vi.advanceTimersByTimeAsync(MINUTE);
    broken = true;
    await vi.advanceTimersByTimeAsync(3 * MINUTE);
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
    sources.usableModes.mockRejectedValueOnce(new Error("odd"));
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
    let release!: (modes: ServerScreenMode[]) => void;
    second.sources.usableModes.mockImplementation(
      () =>
        new Promise<ServerScreenMode[]>((resolve) => {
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
    sources.show.mockImplementationOnce(() => new Promise<void>((resolve) => (started = resolve)));
    await vi.advanceTimersByTimeAsync(MINUTE);
    running.stop();
    started();
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("ends when the switcher was turned off in the settings meanwhile", async () => {
    const settings: AppSettings = { ...DEFAULT_SETTINGS, switcherEnabled: true };
    const sources = { current: null, usableModes: vi.fn(async () => []), show: vi.fn(async () => undefined) };
    const running = startSwitcher({
      sources,
      settings: () => settings,
      display: { state: "connected", busy: false },
      log: { info: vi.fn(), warn: vi.fn() },
      onSwitched: vi.fn(),
    });
    settings.switcherEnabled = false;
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(sources.usableModes).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    running.stop();
  });
});
