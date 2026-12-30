import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { capturerOptions, windows, electron, recovery, capturer, ses, loading, layout } = vi.hoisted(() => {
  const loadState = { fail: false, pending: null as Promise<void> | null };
  const created: InstanceType<typeof FakeWindow>[] = [];
  const sessionMock = {
    setPermissionCheckHandler: vi.fn(),
    setPermissionRequestHandler: vi.fn(),
    setDevicePermissionHandler: vi.fn(),
    webRequest: { onBeforeRequest: vi.fn() },
  };
  /** An offscreen BrowserWindow that records what the host does with it. */
  class FakeWindow {
    readonly options: Record<string, unknown>;
    destroyed = false;
    contentsDestroyed = false;
    readonly events = new Map<string, (...args: never[]) => void>();
    openHandler: (() => unknown) | null = null;
    readonly setContentSize = vi.fn();
    readonly getContentBounds = vi.fn(() => ({ x: 0, y: 0, width: 600, height: 1024 }));
    readonly destroy = vi.fn(() => {
      this.destroyed = true;
    });
    readonly send = vi.fn();
    readonly invalidate = vi.fn();
    readonly isDestroyed = () => this.destroyed;
    readonly webContents = {
      isDestroyed: () => this.destroyed || this.contentsDestroyed,
      on: (event: string, handler: (...args: never[]) => void) => {
        this.events.set(event, handler);
      },
      setWindowOpenHandler: (handler: () => unknown) => {
        this.openHandler = handler;
      },
      loadURL: vi.fn(
        () =>
          loadState.pending ?? (loadState.fail ? Promise.reject(new Error("no file")) : Promise.resolve()),
      ),
      send: this.send,
      invalidate: this.invalidate,
    };

    /** @param options the BrowserWindow options */
    constructor(options: Record<string, unknown>) {
      this.options = options;
      created.push(this);
    }
  }
  const layoutState = {
    size: { width: 320, height: 480 },
    listeners: [] as Array<(size: { width: number; height: number }) => void>,
    round: false,
    roundListeners: [] as Array<(round: boolean) => void>,
  };
  return {
    windows: created,
    ses: sessionMock,
    loading: loadState,
    layout: layoutState,
    electron: { BrowserWindow: FakeWindow, session: { fromPartition: vi.fn(() => sessionMock) } },
    recovery: { attachCrashRecovery: vi.fn() },
    capturer: { capture: vi.fn(), reset: vi.fn() },
    capturerOptions: { value: "not created" as unknown },
  };
});

vi.mock("electron", () => electron);
vi.mock("./crashRecovery", () => recovery);
vi.mock("./frameCapture", () => ({
  createFrameCapturer: (options: unknown) => {
    capturerOptions.value = options;
    return capturer;
  },
}));
vi.mock("./viewLayout", () => ({
  getLayoutSize: () => layout.size,
  getLayoutRound: () => layout.round,
  onLayoutRoundChange: (listener: (round: boolean) => void) => {
    layout.roundListeners.push(listener);
  },
  onLayoutSizeChange: (listener: (size: { width: number; height: number }) => void) => {
    layout.listeners.push(listener);
  },
}));

import { TemplateHost } from "./templateView";
import type { CaptureSource } from "./frameCapture";

const log = vi.fn();
const schema = {
  safeParse: (value: unknown) =>
    typeof value === "object" && value !== null && "kind" in value
      ? { success: true, data: { ...(value as object), cleaned: true } }
      : { success: false },
};

/** @returns a fresh host */
function makeHost(): TemplateHost {
  return new TemplateHost({
    preloadPath: "C:\\app\\templatePreload.js",
    pageUrl: "glimmer://app/templates/steam/index.html",
    cardSchema: schema,
    log,
  });
}

/** @returns the newest window */
function latest() {
  return windows.at(-1)!;
}

/**
 * Tell every host that the display size changed (what viewLayout does).
 * @param width the new frame width
 * @param height the new frame height
 */
function announce(width: number, height: number): void {
  layout.size = { width, height };
  for (const listener of layout.listeners) listener(layout.size);
}

/**
 * A load that fails only when the test says so.
 * @returns the pending load and the call that fails it
 */
function failLater(): { promise: Promise<void>; reject: (error: Error) => void } {
  // Set at once: the executor runs synchronously.
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((_resolve, fail) => {
    reject = fail;
  });
  return { promise, reject };
}

beforeEach(() => {
  vi.clearAllMocks();
  windows.length = 0;
  loading.fail = false;
  loading.pending = null;
  layout.size = { width: 320, height: 480 };
  layout.listeners.length = 0;
});

describe("the template partition", () => {
  it("denies every permission and device", () => {
    makeHost();
    expect((ses.setPermissionCheckHandler.mock.calls[0]![0] as () => boolean)()).toBe(false);
    const callback = vi.fn();
    (ses.setPermissionRequestHandler.mock.calls[0]![0] as (...a: unknown[]) => void)({}, "camera", callback);
    expect(callback).toHaveBeenCalledWith(false);
    expect((ses.setDevicePermissionHandler.mock.calls[0]![0] as () => boolean)()).toBe(false);
  });

  it("cancels every network request of the page", () => {
    makeHost();
    const [filter, handler] = ses.webRequest.onBeforeRequest.mock.calls[0]!;
    expect((filter as { urls: string[] }).urls).toEqual(
      expect.arrayContaining(["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"]),
    );
    const callback = vi.fn();
    (handler as (d: unknown, cb: (r: unknown) => void) => void)({}, callback);
    expect(callback).toHaveBeenCalledWith({ cancel: true });
  });
});

describe("open", () => {
  it("creates a sandboxed offscreen window that is never shown, at the display size, and loads the template", async () => {
    const host = makeHost();
    await host.open();
    expect(latest().options).toMatchObject({
      show: false,
      frame: false,
      skipTaskbar: true,
      focusable: false,
      useContentSize: true,
      width: 320,
      height: 480,
      backgroundColor: "#000000",
      webPreferences: expect.objectContaining({
        offscreen: true,
        partition: "turing-template",
        preload: "C:\\app\\templatePreload.js",
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        backgroundThrottling: false,
      }),
    });
    expect(latest().webContents.loadURL).toHaveBeenCalledWith("glimmer://app/templates/steam/index.html");
  });

  it("sets the size once more after creating the window: Windows cuts a new window down to the screen", async () => {
    announce(600, 1024);
    await makeHost().open();
    expect(latest().options).toMatchObject({ width: 600, height: 1024 });
    expect(latest().setContentSize).toHaveBeenCalledWith(600, 1024);
  });

  it("does nothing when the view is already open", async () => {
    const host = makeHost();
    await host.open();
    await host.open();
    expect(windows).toHaveLength(1);
  });

  it("captures the same picture again after a new start: the renderer has emptied its scene", async () => {
    const host = makeHost();
    await host.open();
    expect(capturer.reset).not.toHaveBeenCalled();
    await host.open();
    expect(capturer.reset).toHaveBeenCalledOnce();
  });

  it("opens a new view when the old one is destroyed", async () => {
    const host = makeHost();
    await host.open();
    latest().destroyed = true;
    await host.open();
    expect(windows).toHaveLength(2);
  });

  it("denies popups and blocks navigation and redirects", async () => {
    await makeHost().open();
    expect(latest().openHandler?.()).toEqual({ action: "deny" });
    for (const name of ["will-navigate", "will-redirect"]) {
      const event = { preventDefault: vi.fn() };
      (latest().events.get(name) as unknown as (e: unknown) => void)(event);
      expect(event.preventDefault).toHaveBeenCalledTimes(1);
    }
  });

  it("closes the half-open view and reports a template that cannot be loaded", async () => {
    const host = makeHost();
    loading.fail = true;
    await expect(host.open()).rejects.toThrow("no file");
    expect(latest().destroy).toHaveBeenCalledTimes(1);
    loading.fail = false;
    await expect(host.open()).resolves.toBeUndefined();
    expect(windows).toHaveLength(2);
  });

  it("leaves a newer window alone when the load of an older, closed one fails afterwards", async () => {
    const host = makeHost();
    const firstLoad = failLater();
    loading.pending = firstLoad.promise;
    const first = host.open();
    loading.pending = null;
    host.close();
    await host.open();
    const second = latest();
    firstLoad.reject(new Error("window destroyed"));
    await expect(first).rejects.toThrow("window destroyed");
    expect(second.destroy).not.toHaveBeenCalled();
    expect(host.isTemplateContents(second.webContents as never)).toBe(true);
  });

  it("logs crash-recovery messages and drops page readiness when the page is gone", async () => {
    const host = makeHost();
    await host.open();
    const { log: sink, onGone } = recovery.attachCrashRecovery.mock.calls[0]![1] as {
      log: (m: string) => void;
      onGone: () => void;
    };
    sink("reloaded");
    expect(log).toHaveBeenCalledWith("reloaded");
    host.sendCard({ kind: "x" });
    (latest().events.get("did-finish-load") as () => void)();
    latest().send.mockClear();
    onGone();
    host.sendCard({ kind: "y" });
    expect(latest().send).not.toHaveBeenCalled();
  });

  it("works without a log sink", async () => {
    const host = new TemplateHost({
      preloadPath: "p",
      pageUrl: "i",
      cardSchema: schema,
    });
    await host.open();
    const { log: sink } = recovery.attachCrashRecovery.mock.calls[0]![1] as { log: (m: string) => void };
    expect(() => sink("x")).not.toThrow();
    host.sendCard("bad");
  });
});

/**
 * Open a host whose page finished loading.
 * @returns the host
 */
async function openReady(): Promise<TemplateHost> {
  const host = makeHost();
  await host.open();
  (latest().events.get("did-finish-load") as () => void)();
  return host;
}

describe("cards", () => {
  it("hands the checked card to the page once it is loaded", async () => {
    const host = await openReady();
    host.sendCard({ kind: "profile", extra: 1 });
    expect(latest().send).toHaveBeenCalledWith("template:card", { kind: "profile", extra: 1, cleaned: true });
  });

  it("holds the card back until the page finished loading and replays it then", async () => {
    const host = makeHost();
    await host.open();
    host.sendCard({ kind: "profile" });
    expect(latest().send).not.toHaveBeenCalled();
    (latest().events.get("did-finish-load") as () => void)();
    expect(latest().send).toHaveBeenCalledTimes(1);
  });

  it("drops a card that does not match the schema and says so", async () => {
    const host = await openReady();
    host.sendCard({ nonsense: true });
    expect(latest().send).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(1);
  });

  it("sends nothing before any card or after the window or its page is destroyed", async () => {
    const host = await openReady();
    (latest().events.get("did-finish-load") as () => void)();
    expect(latest().send).not.toHaveBeenCalled();
    host.sendCard({ kind: "profile" });
    latest().send.mockClear();
    latest().contentsDestroyed = true;
    (latest().events.get("did-finish-load") as () => void)();
    latest().destroyed = true;
    (latest().events.get("did-finish-load") as () => void)();
    expect(latest().send).not.toHaveBeenCalled();
  });

  it("accepts a card before the view exists and shows it once it opens", async () => {
    const host = makeHost();
    host.sendCard({ kind: "profile" });
    await host.open();
    (latest().events.get("did-finish-load") as () => void)();
    expect(latest().send).toHaveBeenCalledTimes(1);
  });
});

describe("close", () => {
  it("destroys the window and forgets card and frame", async () => {
    const host = makeHost();
    await host.open();
    host.sendCard({ kind: "profile" });
    host.close();
    expect(latest().destroy).toHaveBeenCalledTimes(1);
    expect(capturer.reset).toHaveBeenCalledTimes(1);
    await host.open();
    (latest().events.get("did-finish-load") as () => void)();
    expect(latest().send).not.toHaveBeenCalled();
  });

  it("does nothing when nothing is open", () => {
    makeHost().close();
    expect(capturer.reset).not.toHaveBeenCalled();
  });

  it("does not destroy a window that is already gone", async () => {
    const host = makeHost();
    await host.open();
    latest().destroyed = true;
    expect(() => host.close()).not.toThrow();
    expect(latest().destroy).not.toHaveBeenCalled();
    expect(capturer.reset).toHaveBeenCalledTimes(1);
  });
});

describe("the display size", () => {
  it("is followed by the open window at once", async () => {
    const host = makeHost();
    await host.open();
    latest().setContentSize.mockClear();
    announce(1024, 600);
    expect(latest().setContentSize).toHaveBeenCalledWith(1024, 600);
  });

  it("is only remembered while no window is open or the window is gone", async () => {
    const host = makeHost();
    announce(600, 1024);
    await host.open();
    expect(latest().options).toMatchObject({ width: 600, height: 1024 });
    latest().destroyed = true;
    latest().setContentSize.mockClear();
    announce(320, 480);
    expect(latest().setContentSize).not.toHaveBeenCalled();
  });
});

describe("invalidate, capture, isTemplateContents", () => {
  it("repaints a live page only", async () => {
    const host = makeHost();
    host.invalidate();
    await host.open();
    host.invalidate();
    latest().contentsDestroyed = true;
    host.invalidate();
    latest().destroyed = true;
    host.invalidate();
    expect(latest().invalidate).toHaveBeenCalledTimes(1);
  });

  it("captures the window's page at its content size", async () => {
    const host = makeHost();
    await host.open();
    capturer.capture.mockResolvedValue({ changed: false });
    await expect(host.capture()).resolves.toEqual({ changed: false });
    const source = capturer.capture.mock.calls[0]![0] as CaptureSource;
    expect(source.webContents).toBe(latest().webContents);
    expect(source.getBounds()).toEqual({ x: 0, y: 0, width: 600, height: 1024 });
  });

  it("has nothing to capture before the window opens or after it closed", async () => {
    const host = makeHost();
    await host.capture();
    await host.open();
    host.close();
    await host.capture();
    expect(capturer.capture).toHaveBeenNthCalledWith(1, null);
    expect(capturer.capture).toHaveBeenNthCalledWith(2, null);
  });

  it("recognises the page's own web contents", async () => {
    const host = makeHost();
    expect(host.isTemplateContents({} as never)).toBe(false);
    await host.open();
    expect(host.isTemplateContents(latest().webContents as never)).toBe(true);
    expect(host.isTemplateContents({} as never)).toBe(false);
    latest().contentsDestroyed = true;
    expect(host.isTemplateContents(latest().webContents as never)).toBe(false);
    latest().destroyed = true;
    expect(host.isTemplateContents(latest().webContents as never)).toBe(false);
  });
});

describe("problems of the page", () => {
  type Listener = (...args: unknown[]) => void;
  const fire = (event: string, ...args: unknown[]): void =>
    (latest().events.get(event) as unknown as Listener)(...args);
  const consoleError = (sourceId: string, lineNumber: number, level = "error"): void =>
    fire("console-message", { level, lineNumber, sourceId, message: "secret card text" });

  it("logs the place of a script error once, never its text or folder", async () => {
    const host = makeHost();
    await host.open();
    consoleError("file:///C:/Users/someone/steam/card.js", 12);
    consoleError("file:///C:/Users/someone/steam/card.js", 12);
    // The Content Source Switcher opens the page again and again.
    host.close();
    await host.open();
    consoleError("file:///C:/Users/someone/steam/card.js", 12);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]![0]).toContain("card.js:12");
    consoleError("", 3);
    expect(log).toHaveBeenCalledTimes(2);
    for (const [message] of log.mock.calls) expect(message).not.toMatch(/secret|someone/);
  });

  it("ignores console messages that are no errors", async () => {
    await makeHost().open();
    consoleError("card.js", 1, "warning");
    expect(log).not.toHaveBeenCalled();
  });

  it("logs a failed preload script by its kind", async () => {
    await makeHost().open();
    fire("preload-error", {}, "C:\\Users\\someone\\preload.js", new TypeError("someone"));
    fire("preload-error", {}, "C:\\Users\\someone\\preload.js", "someone");
    expect(log).toHaveBeenCalledTimes(2);
    expect(log.mock.calls[0]![0]).toContain("TypeError");
    for (const [message] of log.mock.calls) expect(message).not.toContain("someone");
  });

  it("logs a page that gives no picture", () => {
    makeHost();
    (capturerOptions.value as (cause: string) => void)("TIMEOUT");
    expect(log).toHaveBeenCalledWith(expect.stringContaining("TIMEOUT"));
  });
});

describe("a round display", () => {
  afterEach(() => {
    layout.round = false;
  });

  it("tells a page that loads that the display is round, and every change of it", async () => {
    layout.round = true;
    const host = makeHost();
    await host.open();
    (latest().events.get("did-finish-load") as () => void)();
    expect(latest().webContents.send).toHaveBeenCalledWith("template:round", true);
    for (const listener of layout.roundListeners) listener(false);
    expect(latest().webContents.send).toHaveBeenLastCalledWith("template:round", false);
  });
});
