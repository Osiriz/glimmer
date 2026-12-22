import { describe, expect, it } from "vitest";
import { hideWindow, revealWindow } from "./trayWindow";
import type { TrayWindowLike } from "./trayWindow";

/**
 * A window that records the calls made to it.
 * @param destroyed whether the window counts as destroyed
 * @returns the fake window and its calls
 */
function fakeWindow(destroyed = false): TrayWindowLike & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    hide: () => calls.push("hide"),
    show: () => calls.push("show"),
    focus: () => calls.push("focus"),
    isDestroyed: () => destroyed,
  };
}

describe("tray window", () => {
  it("hide: hides the window for real, for every mode", () => {
    const win = fakeWindow();
    hideWindow(win);
    expect(win.calls).toEqual(["hide"]);
  });

  it("reveal: shows and focuses the window", () => {
    const win = fakeWindow();
    revealWindow(win);
    expect(win.calls).toEqual(["show", "focus"]);
  });

  it("does nothing to a destroyed window", () => {
    const win = fakeWindow(true);
    hideWindow(win);
    revealWindow(win);
    expect(win.calls).toEqual([]);
  });
});
