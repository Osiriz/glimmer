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
import { attachCrashRecovery } from "./crashRecovery";
import { createFrameCapturer } from "./frameCapture";
import type { CaptureSource } from "./frameCapture";
import { captureSourceOf, createOffscreenWindow } from "./offscreenWindow";
import { onLayoutSizeChange } from "./viewLayout";
import type { WebsiteCaptureResult } from "../shared/ipc";
import type { DisplaySize } from "../shared/display/lcdRevA";

const PARTITION = "turing-template";

/** The part of a Zod schema the host needs to check a card (parsing also strips unknown keys). */
export interface CardSchema {
  safeParse(value: unknown): { readonly success: boolean; readonly data?: unknown };
}

/** Dependencies of a template view (one per content source). */
export interface TemplateHostOptions {
  /** Absolute path of the template preload script. */
  readonly preloadPath: string;
  /** Absolute path of the template's index.html. */
  readonly indexPath: string;
  /** Schema every card must match before it reaches the page (a card that does not is dropped). */
  readonly cardSchema: CardSchema;
  /** Log sink for crash-recovery warnings (default: none). */
  readonly log?: (message: string) => void;
}

/** Owns the template's offscreen window. */
export class TemplateHost {
  private readonly options: TemplateHostOptions;
  private readonly capturer = createFrameCapturer();
  private window: BrowserWindow | null = null;
  // What the capturer takes its frames from (the window's page and its size).
  private source: CaptureSource | null = null;
  private pageReady = false;
  private lastCard: unknown = null;

  /**
   * Lock down the template partition. Must run after the app is ready.
   * @param options the preload/template paths and the card schema
   */
  constructor(options: TemplateHostOptions) {
    this.options = options;
    const ses = session.fromPartition(PARTITION);
    ses.setPermissionCheckHandler(() => false);
    ses.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
    ses.setDevicePermissionHandler(() => false);
    // The template needs no network at all: cancel everything that is not a
    // local file/data URL.
    ses.webRequest.onBeforeRequest(
      { urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*", "ftp://*/*"] },
      (_details, callback) => callback({ cancel: true }),
    );
    // Another display or a turn between portrait and landscape: the page follows at once.
    onLayoutSizeChange((size) => this.resize(size));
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
   * Create the offscreen window (if needed) and load the template.
   * @throws Error when the template cannot be loaded
   */
  async open(): Promise<void> {
    if (this.live()) return;
    const window = createOffscreenWindow({
      partition: PARTITION,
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
    // The template never navigates; initial loadFile() emits neither event.
    webContents.on("will-navigate", (event) => event.preventDefault());
    webContents.on("will-redirect", (event) => event.preventDefault());
    webContents.on("did-finish-load", () => {
      this.pageReady = true;
      this.flush();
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
      await webContents.loadFile(this.options.indexPath);
    } catch (error) {
      // Without this the half-initialised window would stay set and every later
      // open() would return early, leaving the display black. Only this open()'s window: a stop and a new
      // start meanwhile have replaced it with a healthy one.
      if (this.window === window) this.close();
      throw error;
    }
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
   * Hand a card to the page (replayed once the page finished loading). The card is checked against
   * the source's schema first: the page only ever receives data of the expected shape and size.
   * @param card the card to render
   */
  sendCard(card: unknown): void {
    const parsed = this.options.cardSchema.safeParse(card);
    if (!parsed.success) {
      this.options.log?.("Template card rejected: it does not match its schema.");
      return;
    }
    this.lastCard = parsed.data;
    this.flush();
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
