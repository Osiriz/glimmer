/**
 * The template view: renders one of the app's own HTML templates (the Steam profile card, the
 * Unraid status card, ...) for the smart screen (D53). It is an offscreen window that is never shown: its page is
 * exactly as large as the display in the current orientation (`viewLayout.ts`) at a device scale factor of 1, so a
 * capture is the display's own pixels, whatever the size of the preview box and the scaling of the monitor. The
 * preview shows the captured frame (the scene canvas), not the page. An offscreen window only paints when its page
 * changes; the cards are static, so a card costs nothing between two updates.
 *
 * Isolation: the page is local, runs sandboxed in its own in-memory partition
 * without Node access, every network request of that partition is cancelled
 * and navigation is blocked. Data reaches the page only through the template
 * preload bridge (src/templatePreload.ts); images are handed over as data URLs.
 *
 * Resources: the window exists only while the template mode is active; close()
 * destroys it and its renderer process.
 */

import { session } from "electron";
import type { BrowserWindow } from "electron";
import { TEMPLATE_PARTITION } from "./appInfo";
import { attachCrashRecovery } from "./crashRecovery";
import { createFrameCapturer } from "./frameCapture";
import type { CaptureSource, FrameCapturer } from "./frameCapture";
import { networkCause, shapeCause } from "../core/http";
import { captureSourceOf, createOffscreenWindow } from "./offscreenWindow";
import { getLayoutRound, onLayoutRoundChange, onLayoutSizeChange } from "./viewLayout";
import type { WebsiteCaptureResult } from "../shared/ipc";
import type { DisplaySize } from "../shared/display/panelDriver";

/** The part of a Zod schema the host needs to check a card (parsing also strips unknown keys). */
export interface CardSchema {
  safeParse(value: unknown): {
    readonly success: boolean;
    readonly data?: unknown;
    readonly error?: Parameters<typeof shapeCause>[0] | undefined;
  };
}

/** Dependencies of a template view (one per content source). */
export interface TemplateHostOptions {
  /** Absolute path of the template preload script. */
  readonly preloadPath: string;
  /** The address of the template's page. */
  readonly pageUrl: string;
  /** Schema every card must match before it reaches the page (a card that does not is dropped). */
  readonly cardSchema: CardSchema;
  /** Log sink for crashes, errors of the page and rejected cards (default: none). */
  readonly log?: (message: string) => void;
}

/**
 * Where a page error happened, for the log. Only the script's own file name: the address holds the install folder.
 * @param sourceId the address of the script
 * @param line the line in it
 * @returns for example `card.js:120`
 */
function errorPlace(sourceId: string, line: number): string {
  const file = /([\w.-]{1,60})$/.exec(sourceId)?.[1] ?? "unknown script";
  return `${file}:${line}`;
}

/** Owns the template's offscreen window. */
export class TemplateHost {
  private readonly options: TemplateHostOptions;
  private readonly capturer: FrameCapturer;
  private window: BrowserWindow | null = null;
  // What the capturer takes its frames from (the window's page and its size).
  private source: CaptureSource | null = null;
  private pageReady = false;
  private lastCard: unknown = null;
  // What was logged last, kept over a stop and a new start: the Content Source Switcher opens the page again and again.
  private lastPageError: string | null = null;
  private lastRejection: string | null = null;

  /**
   * Lock down the template partition. Must run after the app is ready.
   * @param options the preload/template paths and the card schema
   */
  constructor(options: TemplateHostOptions) {
    this.options = options;
    this.capturer = createFrameCapturer((cause) =>
      options.log?.(`Template view gives no picture (${cause}); the display keeps the old one.`),
    );
    const ses = session.fromPartition(TEMPLATE_PARTITION);
    ses.setPermissionCheckHandler(() => false);
    ses.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
    ses.setDevicePermissionHandler(() => false);
    // The template needs no network at all: cancel everything that is not a
    // page of the app or a data URL.
    ses.webRequest.onBeforeRequest(
      { urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*", "ftp://*/*"] },
      (_details, callback) => callback({ cancel: true }),
    );
    // Another display or a turn between portrait and landscape: the page follows at once.
    onLayoutSizeChange((size) => this.resize(size));
    onLayoutRoundChange((round) => this.sendRound(round));
  }

  /**
   * The open window, if it still exists.
   * @returns the window, or null when none is open
   */
  private live(): BrowserWindow | null {
    return this.window && !this.window.isDestroyed() ? this.window : null;
  }

  /**
   * Whether the webContents belongs to the open template window.
   * @param sender the IPC sender
   * @returns true for the template page's own webContents
   */
  isTemplateContents(sender: unknown): boolean {
    const window = this.live();
    return window !== null && !window.webContents.isDestroyed() && window.webContents === sender;
  }

  /**
   * Create the offscreen window (if needed) and load the template. The next capture reports its frame also when an
   * open window shows the same as before: the renderer empties its scene with every start.
   * @throws Error when the template cannot be loaded
   */
  async open(): Promise<void> {
    if (this.live()) {
      this.capturer.reset();
      return;
    }
    const window = createOffscreenWindow({
      partition: TEMPLATE_PARTITION,
      preload: this.options.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      // The page is static; without throttling its "painted" signal also
      // arrives while the main window is hidden in the tray.
      backgroundThrottling: false,
    });
    const { webContents } = window;
    webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    // The template never navigates; initial loadURL() emits neither event.
    webContents.on("will-navigate", (event) => event.preventDefault());
    webContents.on("will-redirect", (event) => event.preventDefault());
    webContents.on("did-finish-load", () => {
      this.pageReady = true;
      // A new page takes the display for one with corners until it is told.
      if (getLayoutRound()) this.sendRound(true);
      this.flush();
    });
    // A script error keeps the page from reporting the card as painted, so the display would keep its old picture
    // without a trace. The text of the error stays out of the log: it can quote the card.
    webContents.on("console-message", ({ level, lineNumber, sourceId }) => {
      if (level === "error") this.pageError(`error at ${errorPlace(sourceId, lineNumber)}`);
    });
    webContents.on("preload-error", (_event, _path, error) => {
      this.pageError(`preload script failed (${networkCause(error) ?? "unknown"})`);
    });
    // A crashed page renderer would leave the display frozen; the reload replays the last card
    // (did-finish-load above).
    attachCrashRecovery(webContents, {
      label: "Template view",
      log: this.options.log ?? (() => undefined),
      onGone: () => {
        this.pageReady = false;
      },
    });
    this.pageReady = false;
    this.window = window;
    this.source = captureSourceOf(window);
    try {
      await webContents.loadURL(this.options.pageUrl);
    } catch (error) {
      // Without this the half-initialised window would stay set and every later
      // open() would return early, leaving the display black. Only this open()'s window: a stop and a new
      // start meanwhile have replaced it with a healthy one.
      if (this.window === window) this.close();
      throw error;
    }
  }

  /**
   * Log an error of the page, unless it is the same as the last one.
   * @param what the kind and place of the error
   */
  private pageError(what: string): void {
    if (what === this.lastPageError) return;
    this.lastPageError = what;
    this.options.log?.(`Template page: ${what}.`);
  }

  /** Destroy the window and its renderer process. */
  close(): void {
    const window = this.window;
    if (!window) return;
    this.window = null;
    this.source = null;
    this.pageReady = false;
    this.lastCard = null;
    this.capturer.reset();
    if (!window.isDestroyed()) window.destroy();
  }

  /**
   * Give the page the size of the display.
   * @param size the frame size of the display in the current orientation
   */
  private resize(size: DisplaySize): void {
    this.live()?.setContentSize(size.width, size.height);
  }

  /**
   * Tell the page whether the display is round.
   * @param round whether it is
   */
  private sendRound(round: boolean): void {
    const window = this.live();
    if (this.pageReady && window && !window.webContents.isDestroyed()) {
      window.webContents.send("template:round", round);
    }
  }

  /**
   * Hand a card to the page (replayed once the page finished loading). The card is checked against
   * the source's schema first: the page only ever receives data of the expected shape and size.
   * @param card the card to render
   * @returns false when the card was rejected
   */
  sendCard(card: unknown): boolean {
    const parsed = this.options.cardSchema.safeParse(card);
    if (!parsed.success) {
      const cause = (parsed.error && shapeCause(parsed.error)) ?? "unknown";
      if (cause !== this.lastRejection) {
        this.lastRejection = cause;
        this.options.log?.(`Template card rejected: it does not match its schema (${cause}).`);
      }
      return false;
    }
    this.lastRejection = null;
    this.lastCard = parsed.data;
    this.flush();
    return true;
  }

  private flush(): void {
    const window = this.live();
    if (!this.pageReady || !this.lastCard || !window || window.webContents.isDestroyed()) return;
    window.webContents.send("template:card", this.lastCard);
  }

  /** Force a repaint (after a change of the display mode, like the website page). */
  invalidate(): void {
    const window = this.live();
    if (window && !window.webContents.isDestroyed()) window.webContents.invalidate();
  }

  /**
   * Capture the current frame (null when there is no window or frame yet).
   * @returns the frame, or "unchanged"
   */
  capture(): Promise<WebsiteCaptureResult | null> {
    return this.capturer.capture(this.source);
  }
}
