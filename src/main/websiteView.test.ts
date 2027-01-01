import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  windows,
  handlers,
  listeners,
  electron,
  recovery,
  capturer,
  offscreen,
  layout,
  loading,
  page,
  appEvents,
  setups,
  setupModule,
} = vi.hoisted(() => {
  const loadState = { fail: false, error: new Error("ERR_NAME_NOT_RESOLVED") as Error };
  // What the page answers to executeJavaScript (a promise, so a test can let it hang or fail).
  const pageState = { answer: Promise.resolve<unknown>(undefined) };
  const appHandlers = new Map<string, () => void>();
  const created: InstanceType<typeof FakeWindow>[] = [];
  const requestHandlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  const messageListeners = new Map<string, (event: unknown, ...args: unknown[]) => void>();
  /** A BrowserWindow that records what the host does with it. */
  class FakeWindow {
    readonly options: Record<string, unknown>;
    readonly kind: "offscreen" | "setup";
    destroyed = false;
    readonly events = new Map<string, (...args: never[]) => void>();
    readonly windowEvents = new Map<string, (...args: never[]) => void>();
    readonly onceEvents = new Map<string, () => void>();
    openHandler: (() => unknown) | null = null;
    readonly setContentSize = vi.fn();
    readonly setMenu = vi.fn();
    readonly destroy = vi.fn(() => {
      this.destroyed = true;
      this.onceEvents.get("closed")?.();
    });
    readonly loadURL = vi.fn(() => (loadState.fail ? Promise.reject(loadState.error) : Promise.resolve()));
    readonly insertCSS = vi.fn(() => Promise.resolve(""));
    readonly invalidate = vi.fn();
    readonly setFrameRate = vi.fn();
    readonly executeJavaScript = vi.fn((_script: string) => pageState.answer);
    readonly webContents = {
      isDestroyed: () => this.destroyed,
      on: (event: string, handler: (...args: never[]) => void) => {
        // Several handlers of one event run one after the other.
        const previous = this.events.get(event);
        this.events.set(
          event,
          previous
            ? (...args: never[]) => {
                previous(...args);
                handler(...args);
              }
            : handler,
        );
      },
      setWindowOpenHandler: (handler: () => unknown) => {
        this.openHandler = handler;
      },
      loadURL: this.loadURL,
      insertCSS: this.insertCSS,
      invalidate: this.invalidate,
      setFrameRate: this.setFrameRate,
      executeJavaScript: this.executeJavaScript,
    };

    /**
     * @param options the window options
     * @param kind which window the host made of it
     */
    constructor(options: Record<string, unknown>, kind: "offscreen" | "setup" = "setup") {
      this.options = options;
      this.kind = kind;
      created.push(this);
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
  /** A setup window as openSetupWindow returns it; the test decides when and how it closes. */
  class FakeSetup {
    readonly options: Record<string, unknown>;
    readonly resize = vi.fn();
    readonly scrolled = vi.fn(() => true);
    readonly destroy = vi.fn(() => this.finish(null));
    finish: (left: unknown) => void = () => undefined;
    readonly closed: Promise<unknown>;

    /** @param options what the host opened it with */
    constructor(options: Record<string, unknown>) {
      this.options = options;
      this.closed = new Promise((resolve) => {
        this.finish = resolve;
      });
    }
  }
  const openedSetups: FakeSetup[] = [];
  const sizeListeners: Array<(size: { width: number; height: number }) => void> = [];
  return {
    setups: openedSetups,
    setupModule: {
      openSetupWindow: vi.fn((options: Record<string, unknown>) => {
        const setup = new FakeSetup(options);
        openedSetups.push(setup);
        return setup;
      }),
    },
    windows: created,
    loading: loadState,
    page: pageState,
    appEvents: appHandlers,
    handlers: requestHandlers,
    listeners: messageListeners,
    electron: {
      app: { on: vi.fn((event: string, handler: () => void) => appHandlers.set(event, handler)) },
      BrowserWindow: FakeWindow,
      ipcMain: {
        handle: vi.fn((channel: string, handler: never) => requestHandlers.set(channel, handler)),
        on: vi.fn((channel: string, handler: never) => messageListeners.set(channel, handler)),
      },
    },
    recovery: { attachCrashRecovery: vi.fn() },
    capturer: { capture: vi.fn(), reset: vi.fn(), onStuck: (_cause: string): void => undefined },
    offscreen: {
      createOffscreenWindow: vi.fn((preferences: Record<string, unknown>) => {
        return new FakeWindow({ webPreferences: { ...preferences, offscreen: true } }, "offscreen");
      }),
      captureSourceOf: vi.fn((window: unknown) => ({ window })),
    },
    layout: {
      size: { width: 600, height: 1024 },
      listeners: sizeListeners,
      getLayoutSize: vi.fn(() => layout.size),
      onLayoutSizeChange: vi.fn((listener: (size: { width: number; height: number }) => void) => {
        sizeListeners.push(listener);
      }),
    },
  };
});

vi.mock("electron", () => electron);
vi.mock("./crashRecovery", () => recovery);
vi.mock("./frameCapture", () => ({
  createFrameCapturer: (onStuck: (cause: string) => void) => {
    capturer.onStuck = onStuck;
    return capturer;
  },
}));
vi.mock("./offscreenWindow", () => offscreen);
vi.mock("./viewLayout", () => ({
  getLayoutSize: layout.getLayoutSize,
  onLayoutSizeChange: layout.onLayoutSizeChange,
}));
vi.mock("./sessionPolicy", () => ({ WEBSITE_PARTITION: "persist:test-website" }));
vi.mock("./setupWindow", () => setupModule);

import { SETUP_FRAME_PRELOAD_PATH, SETUP_FRAME_URL } from "./appInfo";
import {
  PAGE_LOAD_MAX_MS,
  registerWebsiteIpc,
  SCROLL_READ_TIMEOUT_MS,
  SCROLL_RETRY_MS,
  WEBSITE_FRAME_RATE,
  WebsiteViewHost,
} from "./websiteView";

const log = { warn: vi.fn() };

/**
 * A main window the setup window can be modal to.
 * @param destroyed whether it is destroyed
 * @returns the fake window
 */
function fakeMainWindow(destroyed = false) {
  return { isDestroyed: () => destroyed };
}

let mainWindow: ReturnType<typeof fakeMainWindow> | null;

/** @returns a fresh host on the current main window */
function makeHost(): WebsiteViewHost {
  return new WebsiteViewHost({ getMainWindow: () => mainWindow as never, log });
}

/**
 * The newest window of a kind.
 * @param kind the display page ("offscreen") or the setup window
 * @returns the window
 */
function latest(kind: "offscreen" | "setup" = "offscreen") {
  return windows.findLast((window) => window.kind === kind)!;
}

/**
 * Change the display size as viewLayout.ts would.
 * @param width the new width
 * @param height the new height
 */
function changeLayout(width: number, height: number): void {
  layout.size = { width, height };
  for (const listener of layout.listeners) listener(layout.size);
}

beforeEach(() => {
  vi.clearAllMocks();
  windows.length = 0;
  handlers.clear();
  listeners.clear();
  layout.listeners.length = 0;
  layout.size = { width: 600, height: 1024 };
  mainWindow = fakeMainWindow();
  loading.fail = false;
  loading.error = new Error("ERR_NAME_NOT_RESOLVED");
  page.answer = Promise.resolve(undefined);
  appEvents.clear();
  setups.length = 0;
});

/**
 * The scripts a page was given to run.
 * @param window the window of the page
 * @returns the scripts, oldest first
 */
function scripts(window: ReturnType<typeof latest>): string[] {
  return window.executeJavaScript.mock.calls.map(([script]) => script);
}

/**
 * The newest setup window and what the host opened it with.
 * @returns the fake setup window
 */
function latestSetup() {
  return setups.at(-1)!;
}

/**
 * The page callbacks the host hands to the setup window.
 * @returns the callbacks
 */
function setupCallbacks() {
  return latestSetup().options as unknown as {
    harden(webContents: unknown): void;
    scrollTo(webContents: unknown, scroll: { x: number; y: number }): void;
    readScroll(webContents: unknown): Promise<unknown>;
  };
}

/**
 * A page for the setup callbacks to work on (the webpage of a setup window).
 * @returns the fake window whose webContents is the page
 */
function setupPage() {
  return new electron.BrowserWindow({}, "setup");
}

describe("the scroll position", () => {
  it("scrolls the display page after every load, also its own reloads, to the position it was given", async () => {
    const host = makeHost();
    await host.load("https://example.com/", { x: 0, y: 800 });
    const fire = latest().events.get("did-finish-load") as () => void;
    fire();
    fire();
    expect(scripts(latest())).toHaveLength(2);
    expect(scripts(latest())[0]).toContain("window.scrollTo(0, 800)");
    expect(scripts(latest())[0]).toContain(`performance.now() + ${SCROLL_RETRY_MS}`);
  });

  it.each([
    { x: 5, y: 0 },
    { x: 0, y: 5 },
  ])("scrolls a page that is moved in one direction only (%o)", async (scroll) => {
    const host = makeHost();
    await host.load("https://example.com/", scroll);
    (latest().events.get("did-finish-load") as () => void)();
    expect(scripts(latest())[0]).toContain(`window.scrollTo(${scroll.x}, ${scroll.y})`);
  });

  it("leaves a page at the top alone", async () => {
    const host = makeHost();
    await host.load("https://example.com/");
    (latest().events.get("did-finish-load") as () => void)();
    await host.load("https://example.com/", { x: 0, y: 0 });
    (latest().events.get("did-finish-load") as () => void)();
    expect(latest().executeJavaScript).not.toHaveBeenCalled();
  });

  it("does not mind a page that refuses the script", async () => {
    const host = makeHost();
    await host.load("https://example.com/", { x: 5, y: 10 });
    page.answer = Promise.reject(new Error("navigated away"));
    (latest().events.get("did-finish-load") as () => void)();
    await Promise.resolve();
    expect(latest().executeJavaScript).toHaveBeenCalledTimes(1);
  });

  it("opens the setup window where the display shows the page, with the same way of scrolling", () => {
    void makeHost().setup("https://example.com/", { x: 0, y: 300 });
    expect(latestSetup().options["scroll"]).toEqual({ x: 0, y: 300 });
    const window = setupPage();
    setupCallbacks().scrollTo(window.webContents, { x: 0, y: 300 });
    expect(scripts(window)[0]).toContain("window.scrollTo(0, 300)");
  });

  it("opens the setup window at the top without a position", () => {
    void makeHost().setup("https://example.com/");
    expect(latestSetup().options["scroll"]).toEqual({ x: 0, y: 0 });
  });

  it("reads the position the user left the page at", async () => {
    void makeHost().setup("https://example.com/");
    const window = setupPage();
    page.answer = Promise.resolve({ x: 0, y: 1234 });
    await expect(setupCallbacks().readScroll(window.webContents)).resolves.toEqual({ x: 0, y: 1234 });
    expect(scripts(window)[0]).toContain("window.scrollY");
  });

  it.each([
    ["an answer of the wrong shape", () => Promise.resolve<unknown>({ x: "0", y: 50 })],
    ["a negative position", () => Promise.resolve<unknown>({ x: 0, y: -5 })],
    ["a failing script", () => Promise.reject(new Error("gone"))],
  ])("reads no position from %s", async (_name, answer) => {
    void makeHost().setup("https://example.com/");
    page.answer = answer();
    await expect(setupCallbacks().readScroll(setupPage().webContents)).resolves.toBeNull();
  });

  it("does not wait long for a page that does not answer", async () => {
    vi.useFakeTimers();
    try {
      void makeHost().setup("https://example.com/");
      page.answer = new Promise(() => {});
      let read: unknown = "pending";
      void setupCallbacks()
        .readScroll(setupPage().webContents)
        .then((position) => {
          read = position;
        });
      await vi.advanceTimersByTimeAsync(SCROLL_READ_TIMEOUT_MS - 1);
      expect(read).toBe("pending");
      await vi.advanceTimersByTimeAsync(1);
      expect(read).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("closes the setup window before the app quits, since holding it back would cancel the quit", () => {
    const host = makeHost();
    void host.setup("https://example.com/");
    appEvents.get("before-quit")!();
    expect(latestSetup().destroy).toHaveBeenCalledTimes(1);
  });

  it("has no setup window to close when the app quits without one", () => {
    makeHost();
    expect(() => appEvents.get("before-quit")!()).not.toThrow();
  });

  it("loads with the position the renderer sends", async () => {
    registerWebsiteIpc(makeHost(), () => true);
    await invoke("website:load", "https://example.com/", 0, 700);
    (latest().events.get("did-finish-load") as () => void)();
    expect(scripts(latest())[0]).toContain("window.scrollTo(0, 700)");
  });
});

describe("WebsiteViewHost.ensure", () => {
  it("creates one isolated offscreen window for the display page", () => {
    const window = makeHost().ensure();
    expect(window).toBe(latest());
    expect(offscreen.createOffscreenWindow).toHaveBeenCalledWith({
      partition: "persist:test-website",
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      disableDialogs: true,
      backgroundThrottling: false,
    });
    expect(recovery.attachCrashRecovery).toHaveBeenCalledTimes(1);
  });

  it("limits the display page to a few frames per second: the display gets one capture per second", () => {
    makeHost().ensure();
    expect(latest().setFrameRate).toHaveBeenCalledWith(WEBSITE_FRAME_RATE);
    expect(WEBSITE_FRAME_RATE).toBe(5);
  });

  it("returns the same window until it is destroyed", () => {
    const host = makeHost();
    const first = host.ensure();
    expect(host.ensure()).toBe(first);
    latest().destroyed = true;
    expect(host.ensure()).not.toBe(first);
    expect(windows).toHaveLength(2);
  });

  it("logs a crash-recovery message as a warning", () => {
    makeHost().ensure();
    const { log: sink } = recovery.attachCrashRecovery.mock.calls[0]![1] as { log: (m: string) => void };
    sink("reloaded");
    expect(log.warn).toHaveBeenCalledWith("reloaded");
  });

  it("hides the scrollbars after every load", () => {
    makeHost().ensure();
    expect(latest().insertCSS).toHaveBeenCalledTimes(1);
    (latest().events.get("did-finish-load") as () => void)();
    expect(latest().insertCSS).toHaveBeenCalledTimes(2);
  });

  it("does not mind a failing CSS injection", async () => {
    makeHost().ensure();
    latest().insertCSS.mockRejectedValue(new Error("gone"));
    (latest().events.get("did-finish-load") as () => void)();
    await Promise.resolve();
    expect(latest().insertCSS).toHaveBeenCalledTimes(2);
  });

  it("denies popups and blocks navigation or redirects away from http(s)", () => {
    makeHost().ensure();
    expect(latest().openHandler?.()).toEqual({ action: "deny" });
    for (const event of ["will-navigate", "will-redirect"]) {
      const guard = latest().events.get(event) as unknown as (e: unknown, url: string) => void;
      const blocked = { preventDefault: vi.fn() };
      guard(blocked, "file:///etc/passwd");
      expect(blocked.preventDefault).toHaveBeenCalledTimes(1);
      const allowed = { preventDefault: vi.fn() };
      guard(allowed, "https://example.com/");
      expect(allowed.preventDefault).not.toHaveBeenCalled();
    }
    expect(log.warn).toHaveBeenCalledTimes(2);
  });
});

describe("the display size", () => {
  it("resizes a live display page to a new display size", () => {
    const host = makeHost();
    host.ensure();
    changeLayout(1024, 600);
    expect(latest().setContentSize).toHaveBeenCalledWith(1024, 600);
  });

  it("resizes an open setup window too, so the page there keeps the display's layout", () => {
    void makeHost().setup("https://example.com/");
    changeLayout(1024, 600);
    expect(latestSetup().resize).toHaveBeenCalledWith({ width: 1024, height: 600 });
  });

  it("leaves a setup window alone that is already closed", async () => {
    const pending = makeHost().setup("https://example.com/");
    latestSetup().finish({ x: 0, y: 0 });
    await pending;
    changeLayout(1024, 600);
    expect(latestSetup().resize).not.toHaveBeenCalled();
  });

  it("has nothing to resize before the page exists or after it was destroyed", () => {
    const host = makeHost();
    changeLayout(1024, 600);
    host.ensure();
    latest().destroyed = true;
    changeLayout(480, 800);
    expect(latest().setContentSize).not.toHaveBeenCalled();
  });
});

/**
 * Report a failed load the way Chromium does.
 * @param events the handlers of the page
 * @param code Chromium's error number
 * @param description its error text
 * @param isMainFrame whether the page itself failed and not a frame in it
 */
function failLoad(
  events: Map<string, (...args: never[]) => void>,
  code: number,
  description: string,
  isMainFrame = true,
): void {
  const handler = events.get("did-fail-load") as unknown as (...args: unknown[]) => void;
  handler({}, code, description, "https://example.com/?token=secret", isMainFrame);
}

/**
 * Report a navigation of a page as Electron does.
 * @param events the handlers of the page
 * @param status the HTTP status of the answer, -1 for a page without one
 */
function navigated(events: Map<string, (...args: never[]) => void>, status: number): void {
  const handler = events.get("did-navigate") as unknown as (...args: unknown[]) => void;
  handler({}, "https://example.com/?token=secret", status, "secret");
}

describe("a page that is answered with an error", () => {
  it("is logged with its HTTP status, once until it is answered properly", () => {
    makeHost().ensure();
    const { events } = latest();
    const finished = events.get("did-finish-load") as () => void;
    const load = (status: number): void => {
      navigated(events, status);
      finished();
    };
    load(404);
    // The error page finishes loading, which is no recovery.
    load(404);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn).toHaveBeenLastCalledWith(expect.stringContaining("404"));
    load(503);
    expect(log.warn).toHaveBeenCalledTimes(2);
    load(200);
    load(503);
    expect(log.warn).toHaveBeenCalledTimes(3);
    for (const [message] of log.warn.mock.calls) expect(message).not.toContain("secret");
  });

  it("starts at status 400, and an unfinished error page does not count for the next one", () => {
    makeHost().ensure();
    const { events } = latest();
    const finished = events.get("did-finish-load") as () => void;
    for (const status of [-1, 200, 304, 399]) {
      navigated(events, status);
      finished();
    }
    expect(log.warn).not.toHaveBeenCalled();
    navigated(events, 400);
    navigated(events, 200);
    finished();
    navigated(events, 400);
    expect(log.warn).toHaveBeenCalledTimes(2);
  });
});

describe("a page that cannot be loaded", () => {
  it("is logged with its code when it fails later (its own refresh, a reload), once until it loads", () => {
    makeHost().ensure();
    const { events } = latest();
    const finished = events.get("did-finish-load") as () => void;
    failLoad(events, -106, "ERR_INTERNET_DISCONNECTED");
    // Chromium's own error page finishes loading, which is no recovery.
    finished();
    failLoad(events, -106, "ERR_INTERNET_DISCONNECTED");
    finished();
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("ERR_INTERNET_DISCONNECTED"));
    failLoad(events, -999, "odd https://example.com/?token=secret");
    expect(log.warn).toHaveBeenCalledTimes(2);
    expect(log.warn).toHaveBeenLastCalledWith(expect.stringContaining("-999"));
    finished();
    finished();
    failLoad(events, -999, "");
    expect(log.warn).toHaveBeenCalledTimes(3);
    failLoad(events, -998, "https://example.com/?token=secret ERR_FAILED");
    failLoad(events, -997, "ERR_FAILED https://example.com/?token=secret");
    expect(log.warn).toHaveBeenCalledTimes(5);
    for (const [message] of log.warn.mock.calls) expect(message).not.toContain("secret");
  });

  it("is called slow once, and again when it loaded properly in between", async () => {
    vi.useFakeTimers();
    try {
      const host = makeHost();
      host.ensure();
      const { events, loadURL } = latest();
      loadURL.mockImplementation(() => new Promise<void>(() => undefined));
      const loadSlowly = async () => {
        const slow = host.load("https://example.com/");
        await vi.advanceTimersByTimeAsync(PAGE_LOAD_MAX_MS);
        await slow;
      };
      await loadSlowly();
      await loadSlowly();
      expect(log.warn).toHaveBeenCalledTimes(1);
      (events.get("did-finish-load") as () => void)();
      await loadSlowly();
      expect(log.warn).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("is not logged for a replaced load, a frame in the page or a load the renderer hears about", async () => {
    const host = makeHost();
    host.ensure();
    const { events, loadURL } = latest();
    failLoad(events, -3, "ERR_ABORTED");
    failLoad(events, -105, "ERR_NAME_NOT_RESOLVED", false);
    loadURL.mockRejectedValueOnce(new Error("ERR_ABORTED"));
    loadURL.mockRejectedValueOnce(new Error("ERR_NAME_NOT_RESOLVED"));
    const replaced = host.load("https://example.com/");
    const failing = host.load("https://example.org/");
    failLoad(events, -105, "ERR_NAME_NOT_RESOLVED");
    await expect(replaced).rejects.toThrow();
    await expect(failing).rejects.toThrow();
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("stays with the renderer when the load it replaced ends first", async () => {
    const host = makeHost();
    host.ensure();
    const { events, loadURL } = latest();
    loadURL.mockRejectedValueOnce(new Error("ERR_ABORTED"));
    loadURL.mockReturnValueOnce(new Promise<void>(() => undefined));
    const replaced = host.load("https://example.com/");
    void host.load("https://example.org/");
    await expect(replaced).rejects.toThrow();
    failLoad(events, -105, "ERR_NAME_NOT_RESOLVED");
    expect(log.warn).not.toHaveBeenCalled();
    host.clear();
  });

  it("is logged in the setup window, also for the first load", () => {
    void makeHost().setup("https://example.com/");
    const window = setupPage();
    setupCallbacks().harden(window.webContents);
    failLoad(window.events, -105, "ERR_NAME_NOT_RESOLVED");
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it("is not called slow when it was closed or replaced meanwhile", async () => {
    vi.useFakeTimers();
    try {
      const host = makeHost();
      host.ensure();
      latest().loadURL.mockImplementation(() => new Promise<void>(() => undefined));
      const first = host.load("https://example.com/");
      await vi.advanceTimersByTimeAsync(1000);
      const second = host.load("https://example.org/");
      await vi.advanceTimersByTimeAsync(PAGE_LOAD_MAX_MS - 1000);
      await first;
      host.clear();
      await vi.advanceTimersByTimeAsync(1000);
      await second;
      expect(log.warn).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("is logged when it gives no picture", () => {
    makeHost();
    capturer.onStuck("TIMEOUT");
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("TIMEOUT"));
  });
});

describe("WebsiteViewHost.load, clear, invalidate, capture", () => {
  it("loads an address into the display page", async () => {
    await makeHost().load("https://example.com/");
    expect(latest().loadURL).toHaveBeenCalledWith("https://example.com/");
  });

  it("shows a page that never finishes loading after PAGE_LOAD_MAX_MS", async () => {
    vi.useFakeTimers();
    try {
      const host = makeHost();
      let fail: ((error: Error) => void) | undefined;
      host.ensure();
      latest().loadURL.mockReturnValueOnce(
        new Promise<void>((_resolve, reject) => {
          fail = reject;
        }),
      );
      let done = false;
      const pending = host.load("https://example.com/").then(() => {
        done = true;
      });
      await vi.advanceTimersByTimeAsync(PAGE_LOAD_MAX_MS - 1);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await pending;
      expect(done).toBe(true);
      expect(log.warn).toHaveBeenCalledTimes(1);
      expect(log.warn).toHaveBeenCalledWith(expect.stringContaining(" 30 s"));
      // A late failure is no unhandled rejection; its event is logged.
      failLoad(latest().events, -7, "ERR_TIMED_OUT");
      fail?.(new Error("ERR_TIMED_OUT"));
      await vi.advanceTimersByTimeAsync(0);
      expect(log.warn).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("clear destroys the display page and forgets the last frame", () => {
    const host = makeHost();
    const window = host.ensure();
    host.clear();
    expect(window.destroy).toHaveBeenCalledTimes(1);
    expect(capturer.reset).toHaveBeenCalledTimes(1);
    host.ensure();
    expect(windows).toHaveLength(2);
  });

  it("clear without a page only forgets the last frame", () => {
    const host = makeHost();
    host.clear();
    host.ensure();
    latest().destroyed = true;
    host.clear();
    expect(latest().destroy).not.toHaveBeenCalled();
    expect(capturer.reset).toHaveBeenCalledTimes(2);
  });

  it("wakes the compositor of a live page only", () => {
    const host = makeHost();
    host.invalidate();
    host.ensure();
    host.invalidate();
    expect(latest().invalidate).toHaveBeenCalledTimes(1);
    latest().destroyed = true;
    host.invalidate();
    expect(latest().invalidate).toHaveBeenCalledTimes(1);
  });

  it("captures the display page through the frame capturer", async () => {
    const host = makeHost();
    host.ensure();
    capturer.capture.mockResolvedValue({ changed: false });
    await expect(host.capture()).resolves.toEqual({ changed: false });
    expect(offscreen.captureSourceOf).toHaveBeenCalledWith(latest());
    expect(capturer.capture).toHaveBeenCalledWith({ window: latest() });
  });

  it("captures the same picture again after a new load: the renderer has emptied its scene", async () => {
    const host = makeHost();
    await host.load("https://example.com/");
    capturer.reset.mockClear();
    await host.load("https://example.com/");
    expect(capturer.reset).toHaveBeenCalledOnce();
  });

  it("has nothing to capture without a page", async () => {
    await makeHost().capture();
    expect(capturer.capture).toHaveBeenCalledWith(null);
  });
});

describe("WebsiteViewHost.setup", () => {
  it("opens the setup window for the address at the display size, modal to the main window", () => {
    void makeHost().setup("https://example.com/");
    expect(latestSetup().options).toMatchObject({
      parent: mainWindow,
      url: "https://example.com/",
      size: { width: 600, height: 1024 },
      frameUrl: SETUP_FRAME_URL,
      framePreloadPath: SETUP_FRAME_PRELOAD_PATH,
    });
  });

  it("hands over no main window when there is none", () => {
    mainWindow = null;
    void makeHost().setup("https://example.com/");
    expect(latestSetup().options["parent"]).toBeNull();
  });

  it("uses the page's preferences, so cookies and stored settings reach the display page", () => {
    void makeHost().setup("https://example.com/");
    expect(latestSetup().options["preferences"]).toEqual({
      partition: "persist:test-website",
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      disableDialogs: true,
    });
  });

  it("applies the page rules to the page of the setup window as well", () => {
    void makeHost().setup("https://example.com/");
    const window = setupPage();
    setupCallbacks().harden(window.webContents);
    expect(window.openHandler?.()).toEqual({ action: "deny" });
    expect(window.insertCSS).toHaveBeenCalledTimes(1);
    expect(window.events.has("will-navigate")).toBe(true);
    expect(window.events.has("will-redirect")).toBe(true);
  });

  it("resolves with the position the window was closed with", async () => {
    const pending = makeHost().setup("https://example.com/");
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    latestSetup().finish({ x: 0, y: 640 });
    await expect(pending).resolves.toEqual({ x: 0, y: 640 });
  });

  it("replaces an open setup window with a new one and keeps the new one", async () => {
    const host = makeHost();
    const first = host.setup("https://example.com/");
    const firstSetup = latestSetup();
    void host.setup("https://example.org/");
    expect(firstSetup.destroy).toHaveBeenCalledTimes(1);
    await expect(first).resolves.toBeNull();
    // The older window closing late does not make the host forget the newer one.
    host.clear();
    expect(latestSetup()).not.toBe(firstSetup);
    expect(latestSetup().destroy).toHaveBeenCalledTimes(1);
  });

  it("forgets the window once it is closed, so a later clear leaves it alone", async () => {
    const host = makeHost();
    const pending = host.setup("https://example.com/");
    latestSetup().finish(null);
    await pending;
    host.clear();
    expect(latestSetup().destroy).not.toHaveBeenCalled();
  });

  it("clear closes an open setup window", async () => {
    const host = makeHost();
    const pending = host.setup("https://example.com/");
    host.clear();
    expect(latestSetup().destroy).toHaveBeenCalledTimes(1);
    await expect(pending).resolves.toBeNull();
  });

  it("hands the scroll position of the frame to the open setup window", () => {
    const host = makeHost();
    host.setupScrolled({} as never, 10, 20);
    void host.setup("https://example.com/");
    const event = { sender: {}, senderFrame: null };
    host.setupScrolled(event as never, 10, 20);
    expect(latestSetup().scrolled).toHaveBeenCalledWith(event, 10, 20);
  });
});

/**
 * Call a request/response channel.
 * @param channel the channel
 * @param args the arguments after the event
 * @returns the result
 */
function invoke(channel: string, ...args: unknown[]): Promise<unknown> {
  return Promise.resolve().then(() => handlers.get(channel)?.({}, ...args));
}

/**
 * Send a one-way message.
 * @param channel the channel
 * @param args the arguments after the event
 */
function send(channel: string, ...args: unknown[]): void {
  listeners.get(channel)?.({}, ...args);
}

describe("registerWebsiteIpc", () => {
  let authorized: boolean;
  let host: WebsiteViewHost;

  beforeEach(() => {
    authorized = true;
    host = makeHost();
    registerWebsiteIpc(host, () => authorized);
  });

  it("registers the five channels", () => {
    expect([...handlers.keys(), ...listeners.keys()].toSorted()).toEqual([
      "setupFrame:scroll",
      "website:capture",
      "website:clear",
      "website:load",
      "website:setup",
    ]);
  });

  describe("setupFrame:scroll", () => {
    it("moves the page of the setup window, whose frame page is checked by the window itself", () => {
      void host.setup("https://example.com/");
      authorized = false;
      send("setupFrame:scroll", 40, 300);
      expect(latestSetup().scrolled).toHaveBeenCalledWith({}, 40, 300);
    });

    it.each([[[-1, 0]], [[0, 1.5]], [[0, 16385]], [["0", 0]], [[0]], [[0, 0, 0]]])(
      "ignores the malformed arguments %j",
      (args) => {
        void host.setup("https://example.com/");
        send("setupFrame:scroll", ...args);
        expect(latestSetup().scrolled).not.toHaveBeenCalled();
      },
    );
  });

  describe("website:load", () => {
    it("loads a validated address into the display page and returns it", async () => {
      await expect(invoke("website:load", " https://example.com/a ", 320, 480)).resolves.toBe(
        "https://example.com/a",
      );
      expect(latest().loadURL).toHaveBeenCalledWith("https://example.com/a");
    });

    it.each([
      ["file:///etc/passwd", 320, 480],
      ["not a url", 320, 480],
      ["https://example.com", "x", 480],
    ])("refuses %s", async (...args) => {
      await expect(invoke("website:load", ...args)).rejects.toThrow();
      expect(windows).toHaveLength(0);
    });

    it("refuses an unauthorized sender", async () => {
      authorized = false;
      await expect(invoke("website:load", "https://example.com", 320, 480)).rejects.toThrow();
    });

    it("passes on only the code of a failed load, never the address (it may carry a token)", async () => {
      loading.fail = true;
      loading.error = Object.assign(
        new Error("ERR_NAME_NOT_RESOLVED (-105) loading 'https://example.com/a?token=secret'"),
        { code: "ERR_NAME_NOT_RESOLVED" },
      );
      const error = await invoke("website:load", "https://example.com/a?token=secret", 0, 0).catch(
        (reason: unknown) => reason,
      );
      expect(String(error)).toContain("ERR_NAME_NOT_RESOLVED");
      expect(String(error)).not.toContain("secret");
    });
  });

  describe("website:setup", () => {
    it("opens the setup window for a validated address and resolves once it is closed", async () => {
      const pending = invoke("website:setup", " https://example.com/a ", 0, 300);
      await vi.waitFor(() => expect(setups).toHaveLength(1));
      expect(latestSetup().options).toMatchObject({ url: "https://example.com/a", scroll: { x: 0, y: 300 } });
      latestSetup().finish({ x: 0, y: 640 });
      await expect(pending).resolves.toEqual({ x: 0, y: 640 });
    });

    it.each([
      ["file:///etc/passwd", 0, 0],
      ["not a url", 0, 0],
      [42, 0, 0],
      ["https://example.com", -1, 0],
      ["https://example.com", 0, 10.5],
      ["https://example.com", 0, 1_000_001],
    ])("refuses %s (%s, %s)", async (...args) => {
      await expect(invoke("website:setup", ...args)).rejects.toThrow();
      expect(setups).toHaveLength(0);
    });

    it("refuses an unauthorized sender, missing and extra arguments", async () => {
      await expect(invoke("website:setup", "https://example.com", 0, 0, "extra")).rejects.toThrow();
      await expect(invoke("website:setup", "https://example.com")).rejects.toThrow();
      authorized = false;
      await expect(invoke("website:setup", "https://example.com", 0, 0)).rejects.toThrow();
      expect(setups).toHaveLength(0);
    });
  });

  describe("website:clear", () => {
    it("closes the display page and forgets the last frame", () => {
      host.ensure();
      send("website:clear");
      expect(latest().destroy).toHaveBeenCalledTimes(1);
      expect(capturer.reset).toHaveBeenCalledTimes(1);
    });

    it("ignores an unauthorized sender and extra arguments", () => {
      host.ensure();
      authorized = false;
      send("website:clear");
      authorized = true;
      send("website:clear", "extra");
      expect(latest().destroy).not.toHaveBeenCalled();
    });
  });

  describe("website:capture", () => {
    it("returns the captured frame", async () => {
      capturer.capture.mockResolvedValue({ changed: false });
      await expect(invoke("website:capture")).resolves.toEqual({ changed: false });
    });

    it("refuses an unauthorized sender and extra arguments", async () => {
      await expect(invoke("website:capture", "extra")).rejects.toThrow();
      authorized = false;
      await expect(invoke("website:capture")).rejects.toThrow();
    });
  });
});

describe("WebsiteViewHost details", () => {
  it("labels the page for the crash recovery", () => {
    makeHost().ensure();
    const { label } = recovery.attachCrashRecovery.mock.calls[0]![1] as { label: string };
    expect(label).toMatch(/\S/);
  });

  it("injects a style that hides the scrollbars", () => {
    makeHost().ensure();
    const css = String((latest().insertCSS.mock.calls as unknown[][])[0]?.[0]);
    expect(css).toContain("::-webkit-scrollbar");
    expect(css).toContain("display: none");
  });

  it("names only the scheme of a blocked navigation in the log", () => {
    makeHost().ensure();
    const guard = latest().events.get("will-navigate") as unknown as (e: unknown, url: string) => void;
    guard({ preventDefault: vi.fn() }, "file:///C:/Users/someone/secret.html");
    const message = String(log.warn.mock.calls[0]?.[0]);
    expect(message).toContain("file:");
    expect(message).not.toContain("someone");
  });

  it.each([
    ["website:load", ["https://example.com", 320, 480]],
    ["website:setup", ["https://example.com", 0, 0]],
    ["website:capture", []],
  ])("%s explains the refusal of an unauthorized sender", async (channel, args) => {
    registerWebsiteIpc(makeHost(), () => false);
    const error = await invoke(channel, ...args).then(
      () => null,
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toBe("");
  });
});
