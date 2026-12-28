/**
 * The website for the smart screen (D54). Like the cards (D53) the page renders in an offscreen window that is never
 * shown, exactly as large as the display in the current orientation, so a capture is the display's own pixels. The
 * preview shows the captured frame.
 *
 * Setting a page up (logging in, closing a cookie banner) happens in a separate, visible window (`setupWindow.ts`)
 * where the page lays out at the very same size as on the display; a screen that is too small for it, or a window the
 * user made smaller, scrolls the page like a picture in a frame. "website:setup" opens it, modal to the main window,
 * with the same address in the same persistent partition, so cookies and stored settings carry over. It resolves
 * when the user closes the window, with the position the page was scrolled to; the renderer then loads the page again,
 * scrolled to the same position, and the display shows it as set up. Popups stay denied in both windows.
 *
 * Both windows exist only while they are needed: the display page while the website mode is active, the setup
 * window while the user sets the page up.
 */

import { app, ipcMain } from "electron";
import type { BrowserWindow, WebContents, WebPreferences } from "electron";
import { SETUP_FRAME_PRELOAD_PATH, SETUP_FRAME_URL } from "./appInfo";
import { attachCrashRecovery } from "./crashRecovery";
import { createFrameCapturer } from "./frameCapture";
import type { FrameCapturer } from "./frameCapture";
import type { IpcSenderEvent, IsMainRenderer } from "../core/ipcAuth";
import { captureSourceOf, createOffscreenWindow } from "./offscreenWindow";
import { errorCode, isAllowedWebsiteNavigation, urlScheme, validateWebsiteUrl } from "../core/security";
import { WEBSITE_PARTITION } from "./sessionPolicy";
import { openSetupWindow } from "./setupWindow";
import type { SetupWindow } from "./setupWindow";
import { getLayoutSize, onLayoutSizeChange } from "./viewLayout";
import { parseIpcArgs, tryParseIpcArgs } from "../shared/ipc";
import type { WebsiteCaptureResult } from "../shared/ipc";
import { WebsiteScrollSchema } from "../shared/settings";
import type { WebsiteScroll } from "../shared/settings";

/** Dependencies of the website host. */
export interface WebsiteViewOptions {
  /** The current main window (the setup window is modal to it). */
  readonly getMainWindow: () => BrowserWindow | null;
  readonly log: { warn(message: string): void };
}

/**
 * The frame rate of the display page. The display gets at most one capture per second, so an animated page (a
 * ticker, a video) would paint 60 times a second for nothing at the default rate. Measured (Electron 45.7): at 5 fps
 * the page paints and runs requestAnimationFrame 5 times a second, the rate survives a reload, and a capture waits
 * for the next frame (about 180 ms instead of 15 ms).
 */
export const WEBSITE_FRAME_RATE = 5;

/** How long the page in the setup window may take to report its scroll position when the window closes. */
export const SCROLL_READ_TIMEOUT_MS = 1000;

/** How long a page keeps trying to reach its scroll position while its content is still being built. */
export const SCROLL_RETRY_MS = 5000;

/** How long a page may take to finish loading before it is shown as far as it got: a page whose last image never
 *  arrives must not keep the website form locked until Chromium gives up. */
export const PAGE_LOAD_MAX_MS = 30_000;

/** Chromium's code for a load that was replaced by another one or stopped: no failure. */
const ERR_ABORTED = -3;

/** The top of the page. */
const TOP: WebsiteScroll = { x: 0, y: 0 };

/** The page's preferences, the same for the display page and the setup window. */
const WEBSITE_PREFERENCES: WebPreferences = {
  partition: WEBSITE_PARTITION,
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  // alert()/confirm() of a page would block it with a native dialog nobody sees on the display.
  disableDialogs: true,
};

/** Reports the problems of a website page: each one once, until the page loaded properly or the problem changes. */
interface PageProblems {
  /** Something went wrong; `text` is the whole line. */
  report(text: string): void;
  /** The page loaded. */
  loaded(): void;
}

/**
 * Create the problem report of a page.
 * @param log where the problems go
 * @returns the report
 */
function createPageProblems(log: WebsiteViewOptions["log"]): PageProblems {
  let last: string | null = null;
  return {
    report: (text) => {
      if (text !== last) log.warn(text);
      last = text;
    },
    loaded: () => {
      last = null;
    },
  };
}

/**
 * Log a page that cannot be loaded or is answered with an error, also later: when it refreshes itself or is loaded again
 * after a crash. Only Chromium's code or the HTTP status goes to the log, never the address (it may carry a token).
 * @param webContents the page
 * @param problems where a failure is reported
 * @param isReported whether somebody else reports the failure of the load that is running
 */
function watchLoads(webContents: WebContents, problems: PageProblems, isReported: () => boolean): void {
  // Chromium shows an error page of its own after a failure, and that one finishes loading too, like that of a server.
  let errorPage = false;
  webContents.on("did-navigate", (_event, _url, status) => {
    errorPage = status >= 400;
    if (errorPage) problems.report(`The webpage answered with the HTTP status ${status}.`);
  });
  webContents.on("did-finish-load", () => {
    if (!errorPage) problems.loaded();
    errorPage = false;
  });
  webContents.on("did-fail-load", (_event, code, description, _url, isMainFrame) => {
    if (!isMainFrame || code === ERR_ABORTED) return;
    errorPage = true;
    if (isReported()) return;
    const cause = /^ERR_[A-Z0-9_]{1,55}$/.test(description) ? description : `code ${code}`;
    problems.report(`The webpage could not be loaded (${cause}).`);
  });
}

/**
 * The rules of both website pages: no scrollbars, no popups, only http/https.
 * @param webContents the page
 * @param log where blocked navigations are reported
 */
function hardenPage(webContents: WebContents, log: WebsiteViewOptions["log"]): void {
  // Hide scrollbars so the content fills the display size exactly: a vertical scrollbar would make the
  // page narrower than the display (and the setup window would lay the page out differently).
  const hideScrollbars = (): void => {
    webContents.insertCSS("::-webkit-scrollbar { display: none !important; }").catch(() => {});
  };
  hideScrollbars();
  webContents.on("did-finish-load", hideScrollbars);

  // Never open new windows from the page; links stay inside it.
  webContents.setWindowOpenHandler(() => ({ action: "deny" }));

  // Restrict page-initiated navigation AND server redirects to http/https.
  // will-navigate does not fire for server-side redirects, so will-redirect
  // gets the same guard. Main-process loadURL() calls emit neither event.
  const guard = (event: Electron.Event, url: string): void => {
    if (!isAllowedWebsiteNavigation(url)) {
      event.preventDefault();
      log.warn(`Website navigation blocked (${urlScheme(url)}).`);
    }
  };
  webContents.on("will-navigate", guard);
  webContents.on("will-redirect", guard);
}

/**
 * Scroll a page to a position. A page that builds its content after loading is not long enough at first, so the
 * page tries again every 250 ms for a few seconds until it is there.
 * @param webContents the page
 * @param scroll where to scroll to (validated integers)
 */
function scrollPage(webContents: WebContents, scroll: WebsiteScroll): void {
  if (scroll.x === 0 && scroll.y === 0) return;
  const { x, y } = scroll;
  const script = `(() => {
    const end = performance.now() + ${SCROLL_RETRY_MS};
    const go = () => {
      window.scrollTo(${x}, ${y});
      if ((Math.abs(window.scrollX - ${x}) > 1 || Math.abs(window.scrollY - ${y}) > 1) && performance.now() < end) setTimeout(go, 250);
    };
    go();
  })()`;
  webContents.executeJavaScript(script).catch(() => {});
}

/**
 * Read where a page is scrolled to. The page's answer is untrusted: it is validated, and a page that does not answer
 * in time counts as unknown.
 * @param webContents the page
 * @returns the position, or null when it is unknown
 */
async function readScroll(webContents: WebContents): Promise<WebsiteScroll | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), SCROLL_READ_TIMEOUT_MS);
  });
  try {
    const answer: unknown = await Promise.race([
      webContents.executeJavaScript(
        "({ x: Math.max(0, Math.round(window.scrollX)), y: Math.max(0, Math.round(window.scrollY)) })",
      ),
      timeout,
    ]);
    const parsed = WebsiteScrollSchema.safeParse(answer);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Owns the website's offscreen window, its setup window and the frame capturer. */
export class WebsiteViewHost {
  private window: BrowserWindow | null = null;
  private setupWindow: SetupWindow | null = null;
  // Where the display page is scrolled to after every load (also its own reloads and a crash reload).
  private scroll: WebsiteScroll = TOP;
  // Frame capture with main-process change detection (raw bitmap bytes,
  // BGRA on Windows) so unchanged pages transfer nothing over IPC.
  private readonly capturer: FrameCapturer;
  private readonly options: WebsiteViewOptions;
  private readonly problems: PageProblems;
  // The load whose failure load() passes on to the renderer, which logs it.
  private loading: Promise<void> | null = null;

  /** @param options the main window accessor and logger */
  constructor(options: WebsiteViewOptions) {
    this.options = options;
    this.problems = createPageProblems(options.log);
    this.capturer = createFrameCapturer((cause) =>
      options.log.warn(`The webpage gives no picture (${cause}); the display keeps the old one.`),
    );
    // Another display or a turn between portrait and landscape: the page and an open setup window follow at once.
    onLayoutSizeChange((size) => {
      this.live()?.setContentSize(size.width, size.height);
      this.setupWindow?.resize(size);
    });
    // The setup window holds its closing back to read the scroll position; on quit that would cancel the quit.
    app.on("before-quit", () => this.closeSetup());
  }

  /**
   * The display page's window, if it still exists.
   * @returns the window, or null when none is open
   */
  private live(): BrowserWindow | null {
    return this.window && !this.window.isDestroyed() ? this.window : null;
  }

  /**
   * Create (once) and return the display page's offscreen window. It runs in the isolated website partition where
   * all permissions are denied and no Node integration exists.
   * @returns the window
   */
  ensure(): BrowserWindow {
    const live = this.live();
    if (live) return live;
    // Without throttling the timers of a page that updates itself keep running at full speed, whatever Chromium
    // decides about a window that is never shown (as for the cards).
    const window = createOffscreenWindow({ ...WEBSITE_PREFERENCES, backgroundThrottling: false });
    window.webContents.setFrameRate(WEBSITE_FRAME_RATE);
    // A crashed page renderer would leave the display frozen: reload the page.
    attachCrashRecovery(window.webContents, {
      label: "Website view",
      log: (message) => this.options.log.warn(message),
    });
    hardenPage(window.webContents, this.options.log);
    watchLoads(window.webContents, this.problems, () => this.loading !== null);
    window.webContents.on("did-finish-load", () => scrollPage(window.webContents, this.scroll));
    this.window = window;
    return window;
  }

  /**
   * Load a (validated) address into the display page. The next capture reports its frame also when the page looks the
   * same as before: the renderer empties its scene with every load.
   * @param url the address
   * @param scroll where to scroll the page to once it is loaded
   */
  async load(url: string, scroll: WebsiteScroll = TOP): Promise<void> {
    this.scroll = scroll;
    this.capturer.reset();
    const window = this.ensure();
    const loading = window.webContents.loadURL(url);
    this.loading = loading;
    // Failing after the wait has no caller left to tell: watchLoads() logs it.
    loading.catch(() => undefined);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waited = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        // Not for a page that was closed or replaced meanwhile.
        if (this.loading === loading && this.live() === window) {
          this.problems.report(
            `The webpage did not finish loading within ${PAGE_LOAD_MAX_MS / 1000} s; it is shown as far as it got.`,
          );
        }
        resolve();
      }, PAGE_LOAD_MAX_MS);
    });
    try {
      await Promise.race([loading, waited]);
    } finally {
      clearTimeout(timer);
      if (this.loading === loading) this.loading = null;
    }
  }

  /** Leave the website: close the setup window and the display page (its renderer process ends). */
  clear(): void {
    this.closeSetup();
    const window = this.live();
    this.window = null;
    this.capturer.reset();
    if (window) window.destroy();
  }

  /**
   * Open the page in a visible window where it lays out at the display's size, modal to the main window, so the user
   * can log in or close a cookie banner. Only one setup window exists; a new one replaces it.
   * @param url the (validated) address to set up
   * @param scroll where the page opens (where the display shows it)
   * @returns resolves when the window was closed: with the scroll position the user left the page at, or null when
   *   it is unknown (the window was closed by the app, or the page did not answer)
   */
  setup(url: string, scroll: WebsiteScroll = TOP): Promise<WebsiteScroll | null> {
    this.closeSetup();
    const setup = openSetupWindow({
      parent: this.options.getMainWindow(),
      url,
      scroll,
      size: getLayoutSize(),
      preferences: WEBSITE_PREFERENCES,
      frameUrl: SETUP_FRAME_URL,
      framePreloadPath: SETUP_FRAME_PRELOAD_PATH,
      harden: (webContents) => {
        hardenPage(webContents, this.options.log);
        watchLoads(webContents, createPageProblems(this.options.log), () => false);
      },
      log: this.options.log,
      scrollTo: scrollPage,
      readScroll,
    });
    this.setupWindow = setup;
    return setup.closed.then((left) => {
      if (this.setupWindow === setup) this.setupWindow = null;
      return left;
    });
  }

  /**
   * Move the page in the setup window to where its frame is scrolled to (`setupFrame:scroll`).
   * @param event the IPC event (only the open setup window's own frame page is listened to)
   * @param x how far the frame is scrolled to the right
   * @param y how far the frame is scrolled down
   */
  setupScrolled(event: IpcSenderEvent, x: number, y: number): void {
    this.setupWindow?.scrolled(event, x, y);
  }

  /** Close the setup window, if one is open (its promise resolves). */
  private closeSetup(): void {
    const setup = this.setupWindow;
    this.setupWindow = null;
    setup?.destroy();
  }

  /** Force a repaint of the display page (after a change of the display mode). */
  invalidate(): void {
    this.live()?.webContents.invalidate();
  }

  /**
   * Capture the current frame (null when there is no page or no frame yet).
   * @returns the capture result
   */
  capture(): Promise<WebsiteCaptureResult | null> {
    const window = this.live();
    return this.capturer.capture(window ? captureSourceOf(window) : null);
  }
}

/**
 * Register the website IPC channels. `website:load` and `website:setup` are the main-process gate keepers for all
 * navigation: the URL is validated here again.
 * @param host the website host
 * @param isMainRenderer the sender check of the main window
 */
export function registerWebsiteIpc(host: WebsiteViewHost, isMainRenderer: IsMainRenderer): void {
  // Validate a user-supplied URL and load it into the display page.
  ipcMain.handle("website:load", async (event, ...args: unknown[]) => {
    if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    const [value, x, y] = parseIpcArgs("website:load", args);
    const url = validateWebsiteUrl(value);
    try {
      await host.load(url, { x, y });
    } catch (error) {
      // Electron names the address in the error ("ERR_… loading 'https://…'"). It may carry a token in its query,
      // and the renderer writes the message into the persisted log that "Copy report" hands on: only the code goes on.
      throw new Error(`The page could not be loaded (${errorCode(error)}).`, { cause: error });
    }
    return url;
  });

  // Open the setup window for a user-supplied URL; resolves with the scroll position when the window was closed.
  ipcMain.handle("website:setup", async (event, ...args: unknown[]): Promise<WebsiteScroll | null> => {
    if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    const [value, x, y] = parseIpcArgs("website:setup", args);
    return host.setup(validateWebsiteUrl(value), { x, y });
  });

  // The frame page of the setup window reports where it is scrolled to; the sender is checked by the setup window
  // (its own frame page only).
  ipcMain.on("setupFrame:scroll", (event, ...args: unknown[]) => {
    const parsed = tryParseIpcArgs("setupFrame:scroll", args);
    if (parsed) host.setupScrolled(event, ...parsed);
  });

  // Leave the website mode: the display page and a setup window are closed.
  ipcMain.on("website:clear", (event, ...args: unknown[]) => {
    if (!isMainRenderer(event) || !tryParseIpcArgs("website:clear", args)) return;
    host.clear();
  });

  ipcMain.handle(
    "website:capture",
    async (event, ...args: unknown[]): Promise<WebsiteCaptureResult | null> => {
      if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
      parseIpcArgs("website:capture", args);
      return host.capture();
    },
  );
}
