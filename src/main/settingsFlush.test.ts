import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerSettingsFlush, SETTINGS_FLUSH_DELAY_MS } from "./settingsFlush";

// Register the channel on fakes; `saved` sends the message as the renderer.
function setup() {
  const listeners = new Map<string, (event: never, ...args: unknown[]) => void>();
  const flush = vi.fn();
  const isMainRenderer = vi.fn(() => true);
  registerSettingsFlush({
    ipc: { on: (channel: string, listener: never) => void listeners.set(channel, listener) } as never,
    isMainRenderer,
    flush,
  });
  const saved = (...args: unknown[]): void => listeners.get("app:settingsSaved")!({} as never, ...args);
  return { flush, isMainRenderer, saved };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("registerSettingsFlush", () => {
  it("writes shortly after a save, once for many in a row", () => {
    const { flush, saved } = setup();
    saved();
    vi.advanceTimersByTime(SETTINGS_FLUSH_DELAY_MS - 1);
    saved();
    expect(flush).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(flush).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(SETTINGS_FLUSH_DELAY_MS * 2);
    expect(flush).toHaveBeenCalledTimes(1);
  });

  it("writes again after a later save", () => {
    const { flush, saved } = setup();
    saved();
    vi.advanceTimersByTime(SETTINGS_FLUSH_DELAY_MS);
    saved();
    vi.advanceTimersByTime(SETTINGS_FLUSH_DELAY_MS);
    expect(flush).toHaveBeenCalledTimes(2);
  });

  it("ignores other senders and unexpected arguments", () => {
    const { flush, isMainRenderer, saved } = setup();
    saved("unexpected");
    isMainRenderer.mockReturnValue(false);
    saved();
    vi.advanceTimersByTime(SETTINGS_FLUSH_DELAY_MS);
    expect(flush).not.toHaveBeenCalled();
  });
});
