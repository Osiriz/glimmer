import { beforeEach, describe, expect, it, vi } from "vitest";

const { electron, windows, views, state } = vi.hoisted(() => {
  const shared = {
    workArea: { x: 0, y: 0, width: 1920, height: 1040 },
    // What the window frame (title bar, borders) adds to the content size.
    frame: { width: 16, height: 39 },
    pageLoadFails: false,
    frameLoadFails: false,
  };
  /** A webContents that records what is done with it. */
  class FakeContents {
    destroyed = false;
    readonly events = new Map<string, (...args: never[]) => void>();
    openHandler: (() => unknown) | null = null;
    readonly send = vi.fn();
    readonly focus = vi.fn();
    readonly close = vi.fn(() => {
      this.destroyed = true;
    });
    readonly loadURL = vi.fn(() =>
      shared.pageLoadFails ? Promise.reject(new Error("ERR_NAME_NOT_RESOLVED")) : Promise.resolve(),
    );

    /** @returns whether the page was closed */
    isDestroyed(): boolean {
      return this.destroyed;
    }

    /**
     * @param event the event
     * @param handler its handler
     */
    on(event: string, handler: (...args: never[]) => void): void {
      this.events.set(event, handler);
    }

    /** @param handler the popup handler */
    setWindowOpenHandler(handler: () => unknown): void {
      this.openHandler = handler;
    }
  }
  const createdWindows: FakeWindow[] = [];
  /** A BrowserWindow with a content size and a frame around it. */
  class FakeWindow {
    readonly options: Record<string, unknown>;
    content = { x: 300, y: 200, width: 240, height: 180 };
    destroyed = false;
    readonly webContents = new FakeContents();
    readonly contentView = { addChildView: vi.fn() };
    readonly windowEvents = new Map<string, (...args: never[]) => void>();
    readonly onceEvents = new Map<string, () => void>();
    readonly setMenu = vi.fn();
    readonly setTitle = vi.fn();
    readonly center = vi.fn();
    readonly show = vi.fn();
    readonly setMaximumSize = vi.fn();
    readonly loadURL = vi.fn(() =>
      shared.frameLoadFails ? Promise.reject(new Error("missing")) : Promise.resolve(),
    );
    readonly setContentSize = vi.fn((width: number, height: number) => {
      this.content = { ...this.content, width, height };
    });
    readonly destroy = vi.fn(() => {
      this.destroyed = true;
      this.onceEvents.get("closed")?.();
    });

    /** @param options the window options */
    constructor(options: Record<string, unknown>) {
      this.options = options;
      createdWindows.push(this);
    }

    /** @returns the outer bounds: the content plus the frame */
    getBounds(): { x: number; y: number; width: number; height: number } {
      return {
        x: this.content.x - 8,
        y: this.content.y - 31,
        width: this.content.width + shared.frame.width,
        height: this.content.height + shared.frame.height,
      };
    }

    /** @returns the content bounds */
    getContentBounds(): { x: number; y: number; width: number; height: number } {
      return { ...this.content };
    }

    /** @returns whether the window was destroyed */
    isDestroyed(): boolean {
      return this.destroyed;
    }

    /**
     * @param event the window event
     * @param handler its handler
     */
    on(event: string, handler: (...args: never[]) => void): void {
      this.windowEvents.set(event, handler);
    }

    /**
     * @param event the window event
     * @param handler its handler
     */
    once(event: string, handler: () => void): void {
      this.onceEvents.set(event, handler);
    }
  }
  const createdViews: { clip: FakeView[]; page: FakePageView[] } = { clip: [], page: [] };
  /** The clipping view. */
  class FakeView {
    readonly setBounds = vi.fn();
    readonly addChildView = vi.fn();

    constructor() {
      createdViews.clip.push(this);
    }
  }
  /** The view of the webpage. */
  class FakePageView {
    readonly options: Record<string, unknown>;
    readonly webContents = new FakeContents();
    readonly setBounds = vi.fn();

    /** @param options the view options */
    constructor(options: Record<string, unknown>) {
      this.options = options;
      createdViews.page.push(this);
    }
  }
  return {
    state: shared,
    windows: createdWindows,
    views: createdViews,
    electron: {
      BrowserWindow: FakeWindow,
      View: FakeView,
      WebContentsView: FakePageView,
      screen: { getDisplayMatching: vi.fn(() => ({ workArea: shared.workArea })) },
    },
  };
});

vi.mock("electron", () => electron);

import {
  openSetupWindow,
  SETUP_MIN_SIZE,
  SETUP_SCROLLBAR_PX,
  setupContentSize,
  setupViewport,
} from "./setupWindow";
import type { SetupWindowOptions } from "./setupWindow";

const FRAME_URL = "glimmer://app/setupFrame/index.html";
const SB = SETUP_SCROLLBAR_PX;

/**
 * Options of a setup window for the 7" in portrait.
 * @param overrides what a test changes
 * @returns the options
 */
function setupOptions(overrides: Partial<SetupWindowOptions> = {}): SetupWindowOptions {
  return {
    parent: null,
    url: "https://example.com/",
    scroll: { x: 0, y: 300 },
    size: { width: 600, height: 1024 },
    preferences: { partition: "persist:test", sandbox: true },
    frameUrl: FRAME_URL,
    framePreloadPath: "C:/app/setupFramePreload.js",
    harden: vi.fn(),
    log: { warn: vi.fn() },
    scrollTo: vi.fn(),
    readScroll: vi.fn(() => Promise.resolve({ x: 0, y: 640 })),
    ...overrides,
  };
}

/** @returns the newest setup window */
function latest() {
  return windows.at(-1)!;
}

/** @returns the newest page view */
function pageView() {
  return views.page.at(-1)!;
}

/** @returns the newest clipping view */
function clipView() {
  return views.clip.at(-1)!;
}

/**
 * An IPC event from the frame page of a window.
 * @param window the window whose frame page sends
 * @param url the address of the sending frame
 * @param parent the parent frame (null for the top frame)
 * @returns the event
 */
function frameEvent(window = latest(), url = FRAME_URL, parent: unknown = null) {
  return { sender: window.webContents, senderFrame: { url, parent } } as never;
}

/**
 * The user closes the window (its close button or Alt+F4).
 * @param window the window
 * @returns the close event, to check whether it was held back
 */
function closeByUser(window = latest()) {
  const event = { preventDefault: vi.fn() };
  (window.windowEvents.get("close") as unknown as (e: unknown) => void)(event);
  return event;
}

beforeEach(() => {
  vi.clearAllMocks();
  windows.length = 0;
  views.clip.length = 0;
  views.page.length = 0;
  state.workArea = { x: 0, y: 0, width: 1920, height: 1040 };
  state.pageLoadFails = false;
  state.frameLoadFails = false;
});

describe("setupContentSize", () => {
  it("is the page when the screen holds it", () => {
    expect(setupContentSize({ width: 600, height: 1024 }, { width: 1904, height: 1400 })).toEqual({
      width: 600,
      height: 1024,
    });
  });

  it("needs no scrollbar for a side that fits exactly", () => {
    expect(setupContentSize({ width: 600, height: 1001 }, { width: 900, height: 1001 })).toEqual({
      width: 600,
      height: 1001,
    });
    expect(setupContentSize({ width: 900, height: 600 }, { width: 900, height: 1001 })).toEqual({
      width: 900,
      height: 600,
    });
  });

  it("takes the vertical scrollbar along when only the height has to scroll", () => {
    expect(setupContentSize({ width: 600, height: 1024 }, { width: 1904, height: 1001 })).toEqual({
      width: 600 + SB,
      height: 1001,
    });
  });

  it("takes the horizontal scrollbar along when only the width has to scroll", () => {
    expect(setupContentSize({ width: 1024, height: 600 }, { width: 900, height: 1001 })).toEqual({
      width: 900,
      height: 600 + SB,
    });
  });

  it("is the screen when neither side fits", () => {
    expect(setupContentSize({ width: 1024, height: 1024 }, { width: 800, height: 700 })).toEqual({
      width: 800,
      height: 700,
    });
  });
});

it("needs no scrollbar for a page that fits the screen exactly", () => {
  const page = { width: 600, height: 1000 };
  expect(setupContentSize(page, page)).toEqual(page);
});

describe("setupViewport", () => {
  it("is the whole page when the window holds it", () => {
    expect(setupViewport({ width: 600, height: 1024 }, { width: 600, height: 1024 })).toEqual({
      width: 600,
      height: 1024,
    });
  });

  it("is never larger than the page in a larger window", () => {
    expect(setupViewport({ width: 600, height: 1024 }, { width: 700, height: 1100 })).toEqual({
      width: 600,
      height: 1024,
    });
  });

  it("leaves room for the vertical scrollbar when the page is too high", () => {
    expect(setupViewport({ width: 600, height: 1024 }, { width: 600 + SB, height: 800 })).toEqual({
      width: 600,
      height: 800,
    });
  });

  it("leaves room for both scrollbars when the vertical one makes the page too wide", () => {
    expect(setupViewport({ width: 600, height: 1024 }, { width: 600, height: 800 })).toEqual({
      width: 600 - SB,
      height: 800 - SB,
    });
  });

  it("leaves room for both scrollbars when the horizontal one makes the page too high", () => {
    expect(setupViewport({ width: 1024, height: 600 }, { width: 800, height: 600 })).toEqual({
      width: 800 - SB,
      height: 600 - SB,
    });
  });

  it("is empty in a window smaller than the scrollbars", () => {
    expect(setupViewport({ width: 600, height: 1024 }, { width: 10, height: 10 })).toEqual({
      width: 0,
      height: 0,
    });
  });
});

describe("openSetupWindow", () => {
  it("opens a window modal to the main window, at the page's size when the screen holds it", () => {
    const parent = { isDestroyed: () => false };
    state.workArea = { x: 0, y: 0, width: 2560, height: 1400 };
    openSetupWindow(setupOptions({ parent: parent as never }));
    const window = latest();
    expect(window.options).toMatchObject({
      parent,
      modal: true,
      show: false,
      useContentSize: true,
      minWidth: SETUP_MIN_SIZE.width,
      minHeight: SETUP_MIN_SIZE.height,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      // No menu bar over the website.
      autoHideMenuBar: true,
      title: "Set up page",
      backgroundColor: "#000000",
    });
    expect(window.options).not.toHaveProperty("resizable");
    expect(window.setContentSize).toHaveBeenLastCalledWith(600, 1024);
    expect(window.setMaximumSize).toHaveBeenCalledWith(600 + SB + 16, 1024 + SB + 39);
    expect(window.center).toHaveBeenCalledTimes(1);
    expect(window.show).toHaveBeenCalledTimes(1);
  });

  it("is a window of its own without a usable main window", () => {
    openSetupWindow(setupOptions({ parent: null }));
    expect(latest().options).not.toHaveProperty("parent");
    openSetupWindow(setupOptions({ parent: { isDestroyed: () => true } as never }));
    expect(latest().options).not.toHaveProperty("modal");
  });

  it("is no larger than the screen holds and scrolls the rest", () => {
    // 1040 - 39 = 1001 content pixels high: the 7" (1024) does not fit, its width with the scrollbar does.
    openSetupWindow(setupOptions());
    expect(latest().setContentSize).toHaveBeenLastCalledWith(600 + SB, 1001);
    expect(clipView().setBounds).toHaveBeenLastCalledWith({ x: 0, y: 0, width: 600, height: 1001 });
    expect(pageView().setBounds).toHaveBeenLastCalledWith({ x: 0, y: 0, width: 600, height: 1024 });
  });

  it("keeps at least its smallest size on a tiny work area", () => {
    state.workArea = { x: 0, y: 0, width: 100, height: 100 };
    openSetupWindow(setupOptions());
    expect(latest().setContentSize).toHaveBeenLastCalledWith(SETUP_MIN_SIZE.width, SETUP_MIN_SIZE.height);
  });

  it("loads the frame page with its preload, sandboxed, and the page in a view inside the clipping view", () => {
    const opts = setupOptions();
    openSetupWindow(opts);
    const window = latest();
    expect(window.options["webPreferences"]).toEqual({
      preload: "C:/app/setupFramePreload.js",
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    });
    expect(window.loadURL).toHaveBeenCalledWith(FRAME_URL);
    expect(pageView().options).toEqual({ webPreferences: opts.preferences });
    expect(clipView().addChildView).toHaveBeenCalledWith(pageView());
    expect(window.contentView.addChildView).toHaveBeenCalledWith(clipView());
    expect(pageView().webContents.loadURL).toHaveBeenCalledWith("https://example.com/");
  });

  it("applies the rules of a website page to the page and none of its own to the frame page", () => {
    const opts = setupOptions();
    openSetupWindow(opts);
    expect(opts.harden).toHaveBeenCalledWith(pageView().webContents);
    expect(opts.harden).toHaveBeenCalledTimes(1);
  });

  it("keeps the frame page where it is: no popups, no navigation, no menu, its own title", () => {
    openSetupWindow(setupOptions());
    const window = latest();
    expect(window.webContents.openHandler?.()).toEqual({ action: "deny" });
    const navigate = { preventDefault: vi.fn() };
    (window.webContents.events.get("will-navigate") as unknown as (e: unknown) => void)(navigate);
    expect(navigate.preventDefault).toHaveBeenCalledTimes(1);
    expect(window.setMenu).toHaveBeenCalledWith(null);
    const title = { preventDefault: vi.fn() };
    (window.windowEvents.get("page-title-updated") as unknown as (e: unknown) => void)(title);
    expect(title.preventDefault).toHaveBeenCalledTimes(1);
  });

  it("lets no page keep the window open with a leave-this-page prompt", () => {
    openSetupWindow(setupOptions());
    const event = { preventDefault: vi.fn() };
    (pageView().webContents.events.get("will-prevent-unload") as unknown as (e: unknown) => void)(event);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
  });

  it("names the site in the title, and only the plain title for a page without one", () => {
    openSetupWindow(setupOptions());
    const navigated = pageView().webContents.events.get("did-navigate") as unknown as (
      event: unknown,
      url: string,
    ) => void;
    navigated({}, "https://login.example.com/start?token=1");
    expect(latest().setTitle).toHaveBeenLastCalledWith(
      `${latest().options["title"] as string} – https://login.example.com`,
    );
    for (const url of ["about:blank", "no address"]) {
      navigated({}, url);
      expect(latest().setTitle).toHaveBeenLastCalledWith(latest().options["title"]);
    }
    latest().destroyed = true;
    navigated({}, "https://example.com/");
    expect(latest().setTitle).toHaveBeenCalledTimes(3);
  });

  it("tells the frame page the display's size once it is loaded", () => {
    openSetupWindow(setupOptions());
    (latest().webContents.events.get("did-finish-load") as () => void)();
    expect(latest().webContents.send).toHaveBeenCalledWith("setupFrame:size", 600, 1024);
  });

  it("logs a frame page that does not load, unless the window was closed meanwhile", async () => {
    state.frameLoadFails = true;
    const opts = setupOptions();
    openSetupWindow(opts);
    await Promise.resolve();
    expect(latest().show).toHaveBeenCalledTimes(1);
    expect(opts.log.warn).toHaveBeenCalledTimes(1);
    const closed = setupOptions();
    openSetupWindow(closed).destroy();
    await Promise.resolve();
    expect(closed.log.warn).not.toHaveBeenCalled();
  });

  it("scrolls the page to where the display shows it and gives it the keyboard once it is loaded", async () => {
    const opts = setupOptions();
    openSetupWindow(opts);
    await vi.waitFor(() =>
      expect(opts.scrollTo).toHaveBeenCalledWith(pageView().webContents, { x: 0, y: 300 }),
    );
    expect(pageView().webContents.focus).toHaveBeenCalledTimes(1);
  });

  it("neither scrolls nor focuses a page that did not load", async () => {
    state.pageLoadFails = true;
    const opts = setupOptions();
    openSetupWindow(opts);
    await Promise.resolve();
    await Promise.resolve();
    expect(opts.scrollTo).not.toHaveBeenCalled();
    expect(pageView().webContents.focus).not.toHaveBeenCalled();
  });
});

describe("scrolling the frame", () => {
  it("moves the page by as much as the frame page is scrolled", () => {
    const setup = openSetupWindow(setupOptions());
    expect(setup.scrolled(frameEvent(), 0, 20)).toBe(true);
    expect(pageView().setBounds).toHaveBeenLastCalledWith({ x: 0, y: -20, width: 600, height: 1024 });
  });

  it("never moves the page further than it reaches (a report older than the window size)", () => {
    const setup = openSetupWindow(setupOptions());
    setup.scrolled(frameEvent(), 500, 900);
    // 1001 of 1024 rows are visible: 23 rows to scroll, no column.
    expect(pageView().setBounds).toHaveBeenLastCalledWith({ x: 0, y: -23, width: 600, height: 1024 });
  });

  it("clips the page anew when the user resizes the window", () => {
    const setup = openSetupWindow(setupOptions());
    setup.scrolled(frameEvent(), 0, 10);
    latest().setContentSize(400, 500);
    (latest().windowEvents.get("resize") as () => void)();
    expect(clipView().setBounds).toHaveBeenLastCalledWith({ x: 0, y: 0, width: 400 - SB, height: 500 - SB });
    expect(pageView().setBounds).toHaveBeenLastCalledWith({ x: 0, y: -10, width: 600, height: 1024 });
  });

  it("ignores a resize of a window that is already closed", () => {
    openSetupWindow(setupOptions());
    const window = latest();
    window.destroyed = true;
    clipView().setBounds.mockClear();
    (window.windowEvents.get("resize") as () => void)();
    expect(clipView().setBounds).not.toHaveBeenCalled();
  });

  it.each([
    ["another page", () => frameEvent({ webContents: {} } as never)],
    ["another page of the app", () => frameEvent(latest(), "glimmer://app/renderer/index.html")],
    ["a subframe", () => frameEvent(latest(), FRAME_URL, {})],
  ])("ignores a report from %s", (_name, event) => {
    const setup = openSetupWindow(setupOptions());
    pageView().setBounds.mockClear();
    expect(setup.scrolled(event(), 0, 20)).toBe(false);
    expect(pageView().setBounds).not.toHaveBeenCalled();
  });

  it("ignores a report after the window was closed", () => {
    const setup = openSetupWindow(setupOptions());
    const event = frameEvent();
    setup.destroy();
    expect(setup.scrolled(event, 0, 20)).toBe(false);
  });
});

describe("another display size", () => {
  it("fits the window, the frame and the page to the new size", () => {
    const setup = openSetupWindow(setupOptions());
    setup.resize({ width: 1024, height: 600 });
    const window = latest();
    expect(window.setMaximumSize).toHaveBeenLastCalledWith(1024 + SB + 16, 600 + SB + 39);
    expect(window.setContentSize).toHaveBeenLastCalledWith(1024, 600);
    expect(pageView().setBounds).toHaveBeenLastCalledWith({ x: 0, y: 0, width: 1024, height: 600 });
    expect(window.webContents.send).toHaveBeenCalledWith("setupFrame:size", 1024, 600);
  });

  it("does not tell a frame page that is gone", () => {
    const setup = openSetupWindow(setupOptions());
    latest().webContents.destroyed = true;
    setup.resize({ width: 1024, height: 600 });
    expect(latest().webContents.send).not.toHaveBeenCalled();
  });

  it("leaves a closed window alone", () => {
    const setup = openSetupWindow(setupOptions());
    setup.destroy();
    latest().setContentSize.mockClear();
    setup.resize({ width: 1024, height: 600 });
    expect(latest().setContentSize).not.toHaveBeenCalled();
  });
});

describe("closing", () => {
  it("reads the position when the user closes the window, then closes it and resolves with it", async () => {
    const opts = setupOptions();
    const setup = openSetupWindow(opts);
    const event = closeByUser();
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(opts.readScroll).toHaveBeenCalledWith(pageView().webContents);
    await expect(setup.closed).resolves.toEqual({ x: 0, y: 640 });
    expect(latest().destroy).toHaveBeenCalledTimes(1);
  });

  it("reads only once when the user clicks close again while it reads", async () => {
    const opts = setupOptions();
    const setup = openSetupWindow(opts);
    closeByUser();
    const second = closeByUser();
    expect(second.preventDefault).toHaveBeenCalledTimes(1);
    expect(opts.readScroll).toHaveBeenCalledTimes(1);
    await expect(setup.closed).resolves.toEqual({ x: 0, y: 640 });
  });

  it("does not destroy the window twice when the app closed it while it was read", async () => {
    let answer!: (value: { x: number; y: number }) => void;
    const setup = openSetupWindow(
      setupOptions({
        readScroll: () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      }),
    );
    closeByUser();
    setup.destroy();
    answer({ x: 0, y: 10 });
    await expect(setup.closed).resolves.toBeNull();
    expect(latest().destroy).toHaveBeenCalledTimes(1);
  });

  it("resolves with null when the app closes the window (no position is read)", async () => {
    const opts = setupOptions();
    const setup = openSetupWindow(opts);
    setup.destroy();
    setup.destroy();
    await expect(setup.closed).resolves.toBeNull();
    expect(opts.readScroll).not.toHaveBeenCalled();
    expect(latest().destroy).toHaveBeenCalledTimes(1);
  });

  it("closes the page with the window, since its renderer process would stay otherwise", async () => {
    const setup = openSetupWindow(setupOptions());
    setup.destroy();
    await setup.closed;
    expect(pageView().webContents.close).toHaveBeenCalledTimes(1);
  });

  it("does not close a page that is gone already", async () => {
    const setup = openSetupWindow(setupOptions());
    pageView().webContents.destroyed = true;
    setup.destroy();
    await setup.closed;
    expect(pageView().webContents.close).not.toHaveBeenCalled();
  });
});

describe("a screen that is narrower than the page", () => {
  beforeEach(() => {
    state.workArea = { x: 0, y: 0, width: 500, height: 1400 };
  });

  it("takes the window frame off the width, too", () => {
    openSetupWindow(setupOptions());
    // 500 - 16 = 484 content pixels wide.
    expect(latest().setContentSize).toHaveBeenLastCalledWith(484, 1024 + SB);
  });

  it("moves the page to the left as far as the frame page is scrolled across", () => {
    const setup = openSetupWindow(setupOptions());
    setup.scrolled(frameEvent(), 30, 0);
    expect(pageView().setBounds).toHaveBeenLastCalledWith({ x: -30, y: 0, width: 600, height: 1024 });
  });
});
