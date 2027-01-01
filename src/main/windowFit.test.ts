import { beforeEach, describe, expect, it, vi } from "vitest";
import * as vm from "node:vm";

const { ipc, screenMock } = vi.hoisted(() => ({
  ipc: {
    listeners: new Map<string, (event: unknown, ...args: unknown[]) => void>(),
    on: vi.fn(),
    removeListener: vi.fn(),
  },
  screenMock: { getDisplayMatching: vi.fn() },
}));

vi.mock("electron", () => ({
  ipcMain: {
    on: (channel: string, listener: (event: unknown, ...args: unknown[]) => void) => {
      ipc.listeners.set(channel, listener);
      ipc.on(channel);
    },
    removeListener: (channel: string, listener: unknown) => {
      if (ipc.listeners.get(channel) === listener) ipc.listeners.delete(channel);
      ipc.removeListener(channel);
    },
  },
  screen: screenMock,
}));

import {
  MAIN_WINDOW_MIN_HEIGHT,
  MEASURE_CONTENT_SCRIPT,
  fitContentHeight,
  fitContentWidth,
  fitWindowToContent,
  fitWindowWidth,
  registerWindowFit,
} from "./windowFit";
import type { WidthFitState } from "./windowFit";
import type { BrowserWindow } from "electron";

/** The window methods the fit uses, with the values of a normal window. */
interface FakeWindowState {
  destroyed: boolean;
  maximized: boolean;
  fullScreen: boolean;
  minimized: boolean;
  /** The outer window is this much taller than its content (title bar and borders). */
  frame: number;
  contentHeight: number;
  /** The content is this wide; the outer window is `frameWidth` wider. */
  contentWidth: number;
  frameWidth: number;
  x: number;
  y: number;
  /** What the page answers to the measurement. */
  measured: () => Promise<unknown>;
}

const fake: FakeWindowState = {
  destroyed: false,
  maximized: false,
  fullScreen: false,
  minimized: false,
  frame: 31,
  contentHeight: 830,
  contentWidth: 1180,
  frameWidth: 16,
  x: 0,
  y: 20,
  measured: () => Promise.resolve(922),
};
const setContentSize = vi.fn((width: number, height: number) => {
  fake.contentWidth = width;
  fake.contentHeight = height;
});
const setPosition = vi.fn((x: number, y: number) => {
  fake.x = x;
  void y;
});
const executeJavaScript = vi.fn((script: string) => {
  void script;
  return fake.measured();
});
const log = { warn: vi.fn() };

const window = {
  isDestroyed: () => fake.destroyed,
  isMaximized: () => fake.maximized,
  isFullScreen: () => fake.fullScreen,
  isMinimized: () => fake.minimized,
  getBounds: () => ({
    x: fake.x,
    y: fake.y,
    width: fake.contentWidth + fake.frameWidth,
    height: fake.contentHeight + fake.frame,
  }),
  getContentBounds: () => ({ x: fake.x, y: 0, width: fake.contentWidth, height: fake.contentHeight }),
  setContentSize,
  setPosition,
  webContents: { executeJavaScript },
} as unknown as BrowserWindow;

beforeEach(() => {
  vi.clearAllMocks();
  ipc.listeners.clear();
  Object.assign(fake, {
    destroyed: false,
    maximized: false,
    fullScreen: false,
    minimized: false,
    frame: 31,
    contentHeight: 830,
    contentWidth: 1180,
    frameWidth: 16,
    x: 0,
    y: 20,
    measured: () => Promise.resolve(922),
  });
  // A 1080p display with a 40 px task bar.
  screenMock.getDisplayMatching.mockReturnValue({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } });
});

describe("fitContentHeight", () => {
  it("takes the measured height, rounded up", () => {
    expect(fitContentHeight(921.2, 640, 1000)).toBe(922);
  });

  it("stays within the limits", () => {
    expect(fitContentHeight(500, 640, 1000)).toBe(640);
    expect(fitContentHeight(1500, 640, 1000)).toBe(1000);
  });

  it("keeps the minimum when the screen is too small for it", () => {
    expect(fitContentHeight(900, 640, 500)).toBe(640);
  });
});

describe("fitWindowToContent", () => {
  it("measures the page and gives the window that content height", async () => {
    await fitWindowToContent(window, log);
    expect(executeJavaScript).toHaveBeenCalledWith(MEASURE_CONTENT_SCRIPT);
    expect(setContentSize).toHaveBeenCalledWith(1180, 922);
  });

  it("leaves a window alone that already has the height", async () => {
    fake.contentHeight = 922;
    await fitWindowToContent(window, log);
    expect(setContentSize).not.toHaveBeenCalled();
  });

  it("does not grow beyond the work area below the window's top edge", async () => {
    fake.measured = () => Promise.resolve(2000);
    await fitWindowToContent(window, log);
    // 1040 (work area) - 20 (top edge) - 31 (frame)
    expect(setContentSize).toHaveBeenCalledWith(1180, 989);
  });

  it("does not shrink below the smallest window", async () => {
    fake.measured = () => Promise.resolve(100);
    await fitWindowToContent(window, log);
    expect(setContentSize).toHaveBeenCalledWith(1180, MAIN_WINDOW_MIN_HEIGHT);
  });

  it.each([
    ["is missing", null],
    ["is destroyed", { destroyed: true }],
    ["is maximized", { maximized: true }],
    ["is full screen", { fullScreen: true }],
    ["is minimized", { minimized: true }],
  ])("does nothing when the window %s", async (_name, change) => {
    if (change) Object.assign(fake, change);
    await fitWindowToContent(change === null ? null : window, log);
    expect(executeJavaScript).not.toHaveBeenCalled();
    expect(setContentSize).not.toHaveBeenCalled();
  });

  it("logs a page that cannot be measured and keeps the size", async () => {
    fake.measured = () => Promise.reject(new Error("no page"));
    await fitWindowToContent(window, log);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(setContentSize).not.toHaveBeenCalled();
  });

  it.each([
    ["not a number", "922"],
    ["not finite", Number.NaN],
  ])("ignores an answer that is %s", async (_name, answer) => {
    fake.measured = () => Promise.resolve(answer);
    await fitWindowToContent(window, log);
    expect(setContentSize).not.toHaveBeenCalled();
  });

  it("ignores the answer when the window was destroyed meanwhile", async () => {
    fake.measured = () => {
      fake.destroyed = true;
      return Promise.resolve(922);
    };
    await fitWindowToContent(window, log);
    expect(setContentSize).not.toHaveBeenCalled();
  });

  it("measures down to the bottom of the content, also when the page is scrolled", () => {
    const main = { getBoundingClientRect: () => ({ bottom: 700.2 }) };
    const page = {
      document: { querySelector: (selector: string) => (selector === "main" ? main : null) },
      window: { scrollY: 10 },
    };
    expect(vm.runInNewContext(MEASURE_CONTENT_SCRIPT, page)).toBe(711);
  });
});

describe("fitContentWidth", () => {
  it("grows to the width the preview needs and remembers the width before", () => {
    expect(fitContentWidth(1180, 1470, 1904, null)).toEqual({
      width: 1470,
      state: { base: 1180, grown: 1470 },
    });
  });

  it("rounds a fractional need up", () => {
    expect(fitContentWidth(1180, 1300.2, 1904, null).width).toBe(1301);
  });

  it("leaves a window that is wide enough alone and remembers nothing", () => {
    expect(fitContentWidth(1400, 1150, 1904, null)).toEqual({ width: 1400, state: null });
  });

  it("does not grow beyond what the screen holds", () => {
    expect(fitContentWidth(1180, 1470, 1300, null)).toEqual({
      width: 1300,
      state: { base: 1180, grown: 1300 },
    });
  });

  it("never makes a window narrower than it is when the screen is smaller than the window", () => {
    expect(fitContentWidth(1180, 1470, 1000, null)).toEqual({ width: 1180, state: null });
  });

  it("gives the width back when a smaller preview follows", () => {
    const grown: WidthFitState = { base: 1180, grown: 1470 };
    expect(fitContentWidth(1470, 1150, 1904, grown)).toEqual({ width: 1180, state: null });
  });

  it.each([1468, 1469, 1471, 1472])(
    "gives the width back when the window reports %i instead of 1470 (rounding at a scaled screen)",
    (reported) => {
      const grown: WidthFitState = { base: 1180, grown: 1470 };
      expect(fitContentWidth(reported, 1150, 1904, grown)).toEqual({ width: 1180, state: null });
    },
  );

  it("takes a width more than the rounding away from the grown one as the user's", () => {
    const grown: WidthFitState = { base: 1180, grown: 1470 };
    expect(fitContentWidth(1473, 1150, 1904, grown)).toEqual({ width: 1473, state: null });
    expect(fitContentWidth(1467, 1150, 1904, grown)).toEqual({ width: 1467, state: null });
  });

  it("keeps the first width as the one to go back to over several previews", () => {
    const grown: WidthFitState = { base: 1180, grown: 1470 };
    expect(fitContentWidth(1470, 1250, 1904, grown)).toEqual({
      width: 1250,
      state: { base: 1180, grown: 1250 },
    });
  });

  it("takes the width of a window the user resized as the new starting point", () => {
    const grown: WidthFitState = { base: 1180, grown: 1470 };
    expect(fitContentWidth(1600, 1150, 1904, grown)).toEqual({ width: 1600, state: null });
    expect(fitContentWidth(1300, 1500, 1904, grown)).toEqual({
      width: 1500,
      state: { base: 1300, grown: 1500 },
    });
  });
});

describe("fitWindowWidth", () => {
  it("gives the window the width and keeps its height", () => {
    const state = fitWindowWidth(window, 1470, null);
    expect(setContentSize).toHaveBeenCalledWith(1470, 830);
    expect(state).toEqual({ base: 1180, grown: 1470 });
  });

  it("limits the width to the work area less the window frame", () => {
    screenMock.getDisplayMatching.mockReturnValue({ workArea: { x: 0, y: 0, width: 1366, height: 728 } });
    fitWindowWidth(window, 1470, null);
    expect(setContentSize).toHaveBeenCalledWith(1366 - 16, 830);
  });

  it("moves a window that would stick out of the screen back onto it", () => {
    fake.x = 600;
    fitWindowWidth(window, 1470, null);
    // 1920 (work area) - 1486 (outer width)
    expect(setPosition).toHaveBeenCalledWith(434, 20);
  });

  it("moves a window that is left of the work area back onto it", () => {
    screenMock.getDisplayMatching.mockReturnValue({ workArea: { x: 100, y: 0, width: 1920, height: 1040 } });
    fake.x = 40;
    fitWindowWidth(window, 1470, null);
    expect(setPosition).toHaveBeenCalledWith(100, 20);
  });

  it("leaves the position alone when the window stays on the screen", () => {
    fitWindowWidth(window, 1470, null);
    expect(setPosition).not.toHaveBeenCalled();
  });

  it("does not touch a window that has the width already", () => {
    expect(fitWindowWidth(window, 1000, null)).toBeNull();
    expect(setContentSize).not.toHaveBeenCalled();
    expect(setPosition).not.toHaveBeenCalled();
  });

  it("goes back to the remembered width", () => {
    fake.contentWidth = 1470;
    expect(fitWindowWidth(window, 1000, { base: 1180, grown: 1470 })).toBeNull();
    expect(setContentSize).toHaveBeenCalledWith(1180, 830);
  });

  it.each([
    ["is missing", null],
    ["is destroyed", { destroyed: true }],
    ["is maximized", { maximized: true }],
    ["is full screen", { fullScreen: true }],
    ["is minimized", { minimized: true }],
  ])("does nothing when the window %s and keeps what it remembered", (_name, change) => {
    if (change) Object.assign(fake, change);
    const remembered: WidthFitState = { base: 1180, grown: 1470 };
    expect(fitWindowWidth(change === null ? null : window, 1600, remembered)).toBe(remembered);
    expect(setContentSize).not.toHaveBeenCalled();
  });
});

describe("registerWindowFit", () => {
  const event = { sender: {}, senderFrame: null };

  it("fits the window on the first settings report of the main renderer, once", async () => {
    registerWindowFit({ isMainRenderer: () => true, getWindow: () => window, log });
    const listener = ipc.listeners.get("app:settings-ready")!;
    listener(event);
    await vi.waitFor(() => expect(setContentSize).toHaveBeenCalledTimes(1));
    expect(ipc.listeners.has("app:settings-ready")).toBe(false);
  });

  it("ignores a report with malformed arguments and keeps waiting", () => {
    registerWindowFit({ isMainRenderer: () => true, getWindow: () => window, log });
    ipc.listeners.get("app:settings-ready")!(event, "yes");
    expect(executeJavaScript).not.toHaveBeenCalled();
    expect(ipc.listeners.has("app:settings-ready")).toBe(true);
  });

  it("ignores a sender that is not the main renderer and keeps waiting", () => {
    registerWindowFit({ isMainRenderer: () => false, getWindow: () => window, log });
    ipc.listeners.get("app:settings-ready")!(event);
    expect(executeJavaScript).not.toHaveBeenCalled();
    expect(ipc.listeners.has("app:settings-ready")).toBe(true);
  });

  /**
   * Register the fit and report the settings as applied.
   * @returns the listener of the preview announcement
   */
  async function ready(): Promise<(event: unknown, ...args: unknown[]) => void> {
    registerWindowFit({ isMainRenderer: () => true, getWindow: () => window, log });
    ipc.listeners.get("app:settings-ready")!(event);
    await vi.waitFor(() => expect(setContentSize).toHaveBeenCalledTimes(1));
    setContentSize.mockClear();
    executeJavaScript.mockClear();
    return ipc.listeners.get("view:fitWindow")!;
  }

  describe("view:fitWindow", () => {
    it("fits width and height when a preview is announced after the settings", async () => {
      const listener = await ready();
      listener(event, 1470);
      // The settings fit gave the window the height of the page (922).
      expect(setContentSize).toHaveBeenCalledWith(1470, 922);
      await vi.waitFor(() => expect(executeJavaScript).toHaveBeenCalledTimes(1));
    });

    it("gives the width back when a smaller preview follows", async () => {
      const listener = await ready();
      listener(event, 1470);
      await vi.waitFor(() => expect(executeJavaScript).toHaveBeenCalledTimes(1));
      setContentSize.mockClear();
      listener(event, 1150);
      expect(setContentSize).toHaveBeenCalledWith(1180, expect.any(Number));
    });

    it("holds a size announced before the settings and applies it with the first fit", () => {
      registerWindowFit({ isMainRenderer: () => true, getWindow: () => window, log });
      ipc.listeners.get("view:fitWindow")!(event, 1470);
      expect(setContentSize).not.toHaveBeenCalled();
      expect(executeJavaScript).not.toHaveBeenCalled();
      ipc.listeners.get("app:settings-ready")!(event);
      expect(setContentSize).toHaveBeenCalledWith(1470, 830);
    });

    it("ignores a sender that is not the main renderer", async () => {
      let isMain = true;
      registerWindowFit({ isMainRenderer: () => isMain, getWindow: () => window, log });
      ipc.listeners.get("app:settings-ready")!(event);
      await vi.waitFor(() => expect(setContentSize).toHaveBeenCalledTimes(1));
      isMain = false;
      ipc.listeners.get("view:fitWindow")!(event, 1470);
      expect(setContentSize).toHaveBeenCalledTimes(1);
    });

    it.each([["a text", "1470"], ["nothing"], ["a width of 0", 0], ["a width beyond all limits", 100000]])(
      "ignores %s instead of a width",
      async (_name, ...args) => {
        const listener = await ready();
        listener(event, ...args);
        expect(setContentSize).not.toHaveBeenCalled();
        expect(executeJavaScript).not.toHaveBeenCalled();
      },
    );
  });
});

describe("fitWindowToContent log", () => {
  it("names the reason a page could not be measured", async () => {
    fake.measured = () => Promise.reject(new Error("no page"));
    await fitWindowToContent(window, log);
    expect(String(log.warn.mock.calls[0]?.[0])).toContain("no page");
  });
});
