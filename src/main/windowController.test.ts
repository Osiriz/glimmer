import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { windows, FakeWindow, loading } = vi.hoisted(() => {
  const loadState = { fail: false, message: "missing" };
  const created: InstanceType<typeof Fake>[] = [];
  /** A BrowserWindow that records what the controller does with it. */
  class Fake {
    readonly handlers = new Map<string, (...args: never[]) => void>();
    readonly onceHandlers = new Map<string, () => void>();
    readonly contentHandlers = new Map<string, (...args: never[]) => void>();
    destroyed = false;
    crashed = false;
    visible = false;
    minimized = false;
    openHandler: (() => unknown) | null = null;
    readonly options: Record<string, unknown>;
    readonly loadFile = vi.fn(() =>
      loadState.fail ? Promise.reject(new Error(loadState.message)) : Promise.resolve(),
    );
    readonly show = vi.fn();
    readonly hide = vi.fn();
    readonly focus = vi.fn();
    readonly webContents = {
      setBackgroundThrottling: vi.fn(),
      setWindowOpenHandler: (handler: () => unknown) => {
        this.openHandler = handler;
      },
      on: (event: string, handler: (...args: never[]) => void) => {
        this.contentHandlers.set(event, handler);
      },
      send: vi.fn(),
      isCrashed: () => this.crashed,
      reload: vi.fn(),
    };

    /** @param options the BrowserWindow options */
    constructor(options: Record<string, unknown>) {
      this.options = options;
      created.push(this);
    }

    /** @returns whether the window is destroyed */
    isDestroyed(): boolean {
      return this.destroyed;
    }

    /** @returns whether the window is shown (not hidden) */
    isVisible(): boolean {
      return this.visible;
    }

    /** @returns whether the window is minimized */
    isMinimized(): boolean {
      return this.minimized;
    }

    /**
     * @param event the window event
     * @param handler its handler
     */
    on(event: string, handler: (...args: never[]) => void): void {
      this.handlers.set(event, handler);
    }

    /**
     * @param event the window event
     * @param handler its handler
     */
    once(event: string, handler: () => void): void {
      this.onceHandlers.set(event, handler);
    }
  }
  return { windows: created, FakeWindow: Fake, loading: loadState };
});

vi.mock("electron", () => ({ BrowserWindow: FakeWindow }));

import { StartupGate } from "./startupGate";
import { WindowController } from "./windowController";

const log = { notice: vi.fn(), warn: vi.fn(), error: vi.fn() };
let gate: StartupGate;

/** @returns a fresh controller */
function makeController(): WindowController {
  return new WindowController({ gate, log });
}

/** @returns the newest window */
function latest() {
  return windows.at(-1)!;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  windows.length = 0;
  gate = new StartupGate();
  loading.fail = false;
  loading.message = "missing";
});

afterEach(() => {
  vi.useRealTimers();
});

describe("create", () => {
  it("creates a hidden, hardened window", () => {
    const controller = makeController();
    controller.create();
    const window = latest();
    expect(controller.window).toBe(window);
    expect(window.options).toMatchObject({
      show: false,
      webPreferences: expect.objectContaining({
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        webviewTag: false,
      }),
    });
    expect(window.loadFile).toHaveBeenCalledTimes(1);
    expect(window.webContents.setBackgroundThrottling).toHaveBeenCalledWith(false);
  });

  it("logs a renderer that cannot be loaded", async () => {
    loading.fail = true;
    makeController().create();
    await vi.advanceTimersByTimeAsync(0);
    expect(log.error).toHaveBeenCalledTimes(1);
  });

  it("shows the window on ready-to-show when the gate allows it", () => {
    makeController().create();
    latest().onceHandlers.get("ready-to-show")!();
    expect(latest().show).toHaveBeenCalledTimes(1);
  });

  it("keeps the window hidden on ready-to-show while the gate is deciding", () => {
    gate.beginDeciding();
    makeController().create();
    latest().onceHandlers.get("ready-to-show")!();
    expect(latest().show).not.toHaveBeenCalled();
  });

  it("denies popups and blocks navigation away from the page", () => {
    makeController().create();
    expect(latest().openHandler?.()).toEqual({ action: "deny" });
    const event = { preventDefault: vi.fn() };
    (latest().contentHandlers.get("will-navigate") as (e: unknown, url: string) => void)(
      event,
      "https://evil.example/",
    );
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(log.warn).toHaveBeenCalledTimes(1);
  });
});

describe("closing", () => {
  it("sends the window to the tray instead of closing it", () => {
    const controller = makeController();
    controller.create();
    const event = { preventDefault: vi.fn() };
    (latest().handlers.get("close") as (e: unknown) => void)(event);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(latest().hide).toHaveBeenCalledTimes(1);
  });

  it("really closes once the app is quitting", () => {
    const controller = makeController();
    controller.create();
    controller.markQuitting();
    const event = { preventDefault: vi.fn() };
    (latest().handlers.get("close") as (e: unknown) => void)(event);
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it("forgets the window once it is closed", () => {
    const controller = makeController();
    controller.create();
    latest().handlers.get("closed")!();
    expect(controller.window).toBeNull();
  });
});

/**
 * Report a renderer exit.
 * @param details the exit details
 */
function gone(details: { reason: string; exitCode?: number }): void {
  (latest().contentHandlers.get("render-process-gone") as (e: unknown, d: unknown) => void)({}, details);
}

describe("a crashed renderer", () => {
  it("ignores a clean exit", () => {
    makeController().create();
    gone({ reason: "clean-exit" });
    expect(log.error).not.toHaveBeenCalled();
  });

  it("reloads a crashed page after a short delay", () => {
    makeController().create();
    latest().crashed = true;
    gone({ reason: "crashed", exitCode: 139 });
    expect(log.error).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(500);
    expect(latest().webContents.reload).toHaveBeenCalledTimes(1);
  });

  it("logs a loss without an exit code", () => {
    makeController().create();
    gone({ reason: "killed" });
    expect(log.error).toHaveBeenCalledTimes(1);
  });

  it("does not reload when the window is gone or the page recovered", () => {
    makeController().create();
    gone({ reason: "oom" });
    latest().destroyed = true;
    vi.advanceTimersByTime(500);
    expect(latest().webContents.reload).not.toHaveBeenCalled();
    latest().destroyed = false;
    gone({ reason: "oom" });
    vi.advanceTimersByTime(1000);
    expect(latest().webContents.reload).not.toHaveBeenCalled();
  });

  it("waits longer each time the page keeps crashing, up to 30 s", () => {
    makeController().create();
    latest().crashed = true;
    const reloadsAfter = (ms: number): number => {
      vi.advanceTimersByTime(ms);
      return vi.mocked(latest().webContents.reload).mock.calls.length;
    };
    gone({ reason: "crashed" });
    expect(reloadsAfter(500)).toBe(1);
    gone({ reason: "crashed" });
    expect(reloadsAfter(999)).toBe(1);
    expect(reloadsAfter(1)).toBe(2);
    for (let i = 0; i < 8; i++) {
      gone({ reason: "crashed" });
      reloadsAfter(30_000);
    }
    gone({ reason: "crashed" });
    expect(reloadsAfter(29_999)).toBe(10);
    expect(reloadsAfter(1)).toBe(11);
  });

  it("starts again at the short delay after a minute without a crash", () => {
    makeController().create();
    latest().crashed = true;
    gone({ reason: "crashed" });
    gone({ reason: "crashed" });
    vi.advanceTimersByTime(60_000);
    const before = vi.mocked(latest().webContents.reload).mock.calls.length;
    gone({ reason: "crashed" });
    vi.advanceTimersByTime(500);
    expect(vi.mocked(latest().webContents.reload).mock.calls.length).toBe(before + 1);
  });

  it("does not take an old crash for a crash loop when the system clock was set back", () => {
    makeController().create();
    latest().crashed = true;
    gone({ reason: "crashed" });
    gone({ reason: "crashed" });
    vi.advanceTimersByTime(60_000);
    vi.setSystemTime(Date.now() - 60 * 60_000);
    const before = vi.mocked(latest().webContents.reload).mock.calls.length;
    gone({ reason: "crashed" });
    vi.advanceTimersByTime(500);
    expect(vi.mocked(latest().webContents.reload).mock.calls.length).toBe(before + 1);
  });
});

describe("the tray", () => {
  it("hides the window for real, whatever the display shows: nothing renders in the main window", () => {
    const controller = makeController();
    controller.create();
    controller.moveToTray();
    expect(latest().hide).toHaveBeenCalledTimes(1);
  });

  it("does nothing without a window or with a destroyed one", () => {
    const controller = makeController();
    expect(() => controller.moveToTray()).not.toThrow();
    controller.create();
    latest().destroyed = true;
    controller.moveToTray();
    expect(latest().hide).not.toHaveBeenCalled();
  });
});

describe("show", () => {
  it("brings a hidden window back", () => {
    const controller = makeController();
    controller.create();
    controller.moveToTray();
    controller.show();
    expect(latest().show).toHaveBeenCalled();
    expect(latest().focus).toHaveBeenCalled();
  });

  it("recreates a window that was closed", () => {
    const controller = makeController();
    controller.create();
    latest().handlers.get("closed")!();
    controller.show();
    expect(windows).toHaveLength(2);
    expect(controller.window).toBe(latest());
  });

  it("does not reveal a destroyed window", () => {
    const controller = makeController();
    controller.create();
    latest().destroyed = true;
    controller.show();
    expect(latest().show).not.toHaveBeenCalled();
  });
});

/**
 * The visibility messages the renderer got, in order.
 * @returns the boolean payloads of every "system:visibility" message
 */
function visibilityMessages(): unknown[] {
  return latest()
    .webContents.send.mock.calls.filter((call) => call[0] === "system:visibility")
    .map((call) => call[1]);
}

/**
 * Fire a window event.
 * @param event the event name
 */
function fire(event: "show" | "hide" | "minimize" | "restore"): void {
  latest().handlers.get(event)!();
}

describe("the visibility the renderer is told about", () => {
  it("is false for a page that loads into a hidden window and true once the window is shown", () => {
    makeController().create();
    latest().contentHandlers.get("did-finish-load")!();
    latest().visible = true;
    fire("show");
    expect(visibilityMessages()).toEqual([false, true]);
  });

  it("follows minimize and restore", () => {
    makeController().create();
    latest().visible = true;
    fire("show");
    latest().minimized = true;
    fire("minimize");
    latest().minimized = false;
    fire("restore");
    expect(visibilityMessages()).toEqual([true, false, true]);
  });

  it("is false when the window is hidden for real", () => {
    makeController().create();
    latest().visible = true;
    fire("show");
    latest().visible = false;
    fire("hide");
    expect(visibilityMessages()).toEqual([true, false]);
  });

  it("sends only a change", () => {
    makeController().create();
    latest().visible = true;
    fire("show");
    fire("restore");
    fire("show");
    expect(visibilityMessages()).toEqual([true]);
  });

  it("is sent again to a reloaded page", () => {
    makeController().create();
    latest().visible = true;
    fire("show");
    latest().contentHandlers.get("did-finish-load")!();
    expect(visibilityMessages()).toEqual([true, true]);
  });

  it("is not sent for a destroyed window", () => {
    makeController().create();
    latest().destroyed = true;
    latest().visible = true;
    fire("show");
    expect(visibilityMessages()).toEqual([]);
  });
});

describe("send", () => {
  it("delivers a message to the renderer", () => {
    const controller = makeController();
    controller.create();
    controller.send("tray:selectMode", "gallery");
    expect(latest().webContents.send).toHaveBeenCalledWith("tray:selectMode", "gallery");
  });

  it("drops a message when there is no window", () => {
    expect(() => makeController().send("x")).not.toThrow();
  });
});

describe("window options and log content", () => {
  it("sizes the window by its content and hides the menu bar", () => {
    makeController().create();
    expect(latest().options).toMatchObject({ useContentSize: true, autoHideMenuBar: true });
  });

  it("names the load error in the log", async () => {
    loading.fail = true;
    makeController().create();
    await vi.advanceTimersByTimeAsync(0);
    expect(String(log.error.mock.calls[0]?.[0])).toContain("missing");
  });

  it("keeps the file path (and the user name in it) out of the logged load error", async () => {
    loading.fail = true;
    loading.message = "ERR_FILE_NOT_FOUND (-6) loading 'file:///C:/Users/someone/app/index.html'";
    makeController().create();
    await vi.advanceTimersByTimeAsync(0);
    const message = String(log.error.mock.calls[0]?.[0]);
    expect(message).toContain("ERR_FILE_NOT_FOUND");
    expect(message).not.toContain("someone");
  });

  it("names the reason and the exit code of a lost renderer in the log", () => {
    makeController().create();
    gone({ reason: "crashed", exitCode: 139 });
    const message = String(log.error.mock.calls[0]?.[0]);
    expect(message).toContain("crashed");
    expect(message).toContain("139");
  });

  it("names only the scheme of a blocked navigation in the log", () => {
    makeController().create();
    const navigate = latest().contentHandlers.get("will-navigate") as (e: unknown, url: string) => void;
    navigate({ preventDefault: vi.fn() }, "https://evil.example/path?token=1");
    const message = String(log.warn.mock.calls[0]?.[0]);
    expect(message).toContain("https:");
    expect(message).not.toContain("evil");
  });
});

describe("tray state bookkeeping", () => {
  it("is no longer hidden to the tray after show(), so the window counts as visible again", () => {
    const controller = makeController();
    controller.create();
    latest().visible = true;
    fire("show");
    controller.moveToTray();
    controller.show();
    expect(visibilityMessages()).toEqual([true, false, true]);
  });

  it("keeps the wish to be hidden for a window that is created later", () => {
    const controller = makeController();
    controller.moveToTray(); // no window yet: only the wish to be hidden is kept
    controller.create();
    latest().visible = true;
    fire("show");
    expect(visibilityMessages()).toEqual([false]);
  });
});

/**
 * Fire an event of the newest window.
 * @param event the event
 */
function fireWindowEvent(event: string): void {
  latest().handlers.get(event)!();
}

describe("a page that hangs or cannot start", () => {
  it("logs a hanging page once and that it is back", () => {
    makeController().create();
    fireWindowEvent("responsive");
    expect(log.notice).not.toHaveBeenCalled();
    fireWindowEvent("unresponsive");
    fireWindowEvent("unresponsive");
    expect(log.error).toHaveBeenCalledTimes(1);
    fireWindowEvent("responsive");
    expect(log.notice).toHaveBeenCalledTimes(1);
    fireWindowEvent("unresponsive");
    expect(log.error).toHaveBeenCalledTimes(2);
  });

  it("logs a failed preload script without its path or message", () => {
    makeController().create();
    const preloadError = latest().contentHandlers.get("preload-error") as unknown as (
      event: unknown,
      path: string,
      error: unknown,
    ) => void;
    preloadError({}, "C:\\Users\\someone\\preload.js", new TypeError("someone"));
    preloadError({}, "C:\\Users\\someone\\preload.js", "someone");
    expect(log.error).toHaveBeenCalledTimes(2);
    expect(log.error.mock.calls[0]![0]).toContain("TypeError");
    for (const [message] of log.error.mock.calls) expect(message).not.toContain("someone");
  });
});
