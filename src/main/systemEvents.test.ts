import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { power, screen } = vi.hoisted(() => ({
  power: { on: vi.fn(), handlers: new Map<string, () => void>() },
  screen: { on: vi.fn(), handlers: new Map<string, () => void>() },
}));

vi.mock("electron", () => ({
  powerMonitor: { on: power.on },
  screen: { on: screen.on },
}));

import { registerDisplayChangeKick, registerPowerEvents } from "./systemEvents";

/**
 * A main window that records what is sent to its page.
 * @param destroyed whether the window is already destroyed
 * @returns the fake window
 */
function fakeWindow(destroyed = false) {
  return {
    isDestroyed: () => destroyed,
    webContents: { send: vi.fn(), invalidate: vi.fn() },
  };
}

const log = { notice: vi.fn() };
let window: ReturnType<typeof fakeWindow> | null = fakeWindow();
const onResume = vi.fn();
const invalidateViews = vi.fn();

/**
 * The options the handlers act on.
 * @returns the system-event options
 */
function options() {
  return { getMainWindow: () => window as never, onResume, invalidateViews, log };
}

/**
 * The handler registered for an event.
 * @param emitter the fake emitter (`on` mock)
 * @param name the event name
 * @returns the handler
 */
function handlerOf(emitter: { on: ReturnType<typeof vi.fn> }, name: string): () => void {
  const call = emitter.on.mock.calls.find((c) => c[0] === name);
  return call![1] as () => void;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  window = fakeWindow();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("registerPowerEvents", () => {
  it("tells the renderer to drop the connection on suspend", () => {
    registerPowerEvents(options());
    handlerOf(power, "suspend")();
    expect(window?.webContents.send).toHaveBeenCalledWith("system:suspend");
    expect(log.notice).toHaveBeenCalledTimes(1);
  });

  it("refreshes the sources, then tells the renderer to reconnect on resume", () => {
    registerPowerEvents(options());
    handlerOf(power, "resume")();
    expect(onResume).toHaveBeenCalledTimes(1);
    expect(log.notice).toHaveBeenCalledTimes(1);
    expect(window?.webContents.send).toHaveBeenCalledWith("system:resume");
  });

  it("still tells the renderer to reconnect when refreshing the sources throws", () => {
    onResume.mockImplementationOnce(() => {
      throw new Error("source failed");
    });
    registerPowerEvents(options());
    expect(() => handlerOf(power, "resume")()).toThrow();
    expect(window?.webContents.send).toHaveBeenCalledWith("system:resume");
  });

  it("survives a missing window", () => {
    window = null;
    registerPowerEvents(options());
    expect(() => {
      handlerOf(power, "suspend")();
      handlerOf(power, "resume")();
    }).not.toThrow();
    expect(onResume).toHaveBeenCalledTimes(1);
  });
});

describe("registerDisplayChangeKick", () => {
  const events = ["display-metrics-changed", "display-added", "display-removed"];

  it.each(events)("wakes the compositor after %s settles", (name) => {
    registerDisplayChangeKick(options());
    handlerOf(screen, name)();
    vi.advanceTimersByTime(1499);
    expect(window?.webContents.invalidate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(window?.webContents.invalidate).toHaveBeenCalledTimes(1);
    expect(invalidateViews).toHaveBeenCalledTimes(1);
    expect(window?.webContents.send).toHaveBeenCalledWith("display:changed");
  });

  it("debounces a burst of changes into one kick", () => {
    registerDisplayChangeKick(options());
    handlerOf(screen, "display-metrics-changed")();
    vi.advanceTimersByTime(1000);
    handlerOf(screen, "display-added")();
    vi.advanceTimersByTime(1000);
    expect(window?.webContents.invalidate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    expect(window?.webContents.invalidate).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["no window", () => null],
    ["a destroyed window", () => fakeWindow(true)],
  ])("does nothing with %s", (_name, make) => {
    registerDisplayChangeKick(options());
    window = make();
    handlerOf(screen, "display-removed")();
    vi.advanceTimersByTime(2000);
    expect(invalidateViews).not.toHaveBeenCalled();
  });
});

describe("registerPowerEvents log", () => {
  it.each(["suspend", "resume"])("logs the %s with a message", (name) => {
    registerPowerEvents(options());
    handlerOf(power, name)();
    expect(String(log.notice.mock.calls[0]?.[0])).toMatch(/\S/);
  });
});
