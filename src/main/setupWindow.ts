/**
 * The window a webpage is set up in (D54, D55): the user logs in or closes a cookie banner there. The page lays out at
 * exactly the display's size, as on the display, but the window is only as large as the screen holds and the user can
 * make it smaller: it then scrolls the page like a picture in a frame, vertically and, if needed, horizontally.
 *
 * How: the window itself shows a small local frame page (`setupFrame/index.html`) whose content is as large as the
 * display; its scrollbars are the window's. The webpage is a view of exactly the display's size inside a clipping view
 * that covers the frame page except its scrollbars. The main process works out that part itself with every size of
 * the window (`setupViewport`): a frame page that is covered completely is not rendered and reports late, so it must
 * not decide where its scrollbars are. It only reports where it is scrolled to (`setupFrame:scroll`), and the webpage
 * is moved by that much. The webpage itself scrolls as usual.
 */

import { t } from "../shared/i18n/translate";
import { BrowserWindow, screen, View, WebContentsView } from "electron";
import type { WebContents, WebPreferences } from "electron";
import type { IpcSenderEvent } from "../core/ipcAuth";
import { errorCode, isTrustedRendererFrame } from "../core/security";
import type { DisplaySize } from "../shared/display/panelDriver";
import type { WebsiteScroll } from "../shared/settings";

/** The thickness of the frame page's scrollbars in pixels; `setupFrame/frame.css` sets the same. */
export const SETUP_SCROLLBAR_PX = 14;

/** The smallest content size the user can give the window. */
export const SETUP_MIN_SIZE: DisplaySize = { width: 240, height: 180 };

/** The title of the setup window (the titles of the pages do not replace it). */

/**
 * The content size the window opens at: the whole page when the screen holds it, otherwise as much as the screen
 * holds. A side that has to scroll takes the other side's scrollbar along, so a page that only scrolls vertically
 * does not need a horizontal scrollbar as well.
 * @param page the size of the page (the display's frame size)
 * @param room the largest content size a window can have on the screen
 * @returns the content size of the window
 */
export function setupContentSize(page: DisplaySize, room: DisplaySize): DisplaySize {
  const scrollsDown = page.height > room.height;
  const scrollsAcross = page.width > room.width;
  return {
    width: Math.min(page.width + (scrollsDown ? SETUP_SCROLLBAR_PX : 0), room.width),
    height: Math.min(page.height + (scrollsAcross ? SETUP_SCROLLBAR_PX : 0), room.height),
  };
}

/**
 * The part of the window the page is seen in: the content less the scrollbars the frame page shows. A scrollbar is
 * shown on a side the page does not fit, and one scrollbar can make the other necessary (as the browser decides).
 * @param page the size of the page (the display's frame size)
 * @param content the content size of the window
 * @returns the size of the visible part, never larger than the page
 */
export function setupViewport(page: DisplaySize, content: DisplaySize): DisplaySize {
  let down = page.height > content.height;
  const across = page.width > content.width - (down ? SETUP_SCROLLBAR_PX : 0);
  down = page.height > content.height - (across ? SETUP_SCROLLBAR_PX : 0);
  return {
    width: Math.max(0, Math.min(page.width, content.width - (down ? SETUP_SCROLLBAR_PX : 0))),
    height: Math.max(0, Math.min(page.height, content.height - (across ? SETUP_SCROLLBAR_PX : 0))),
  };
}

/** What a setup window needs from the website host. */
export interface SetupWindowOptions {
  /** The window it is modal to (none: a window of its own). */
  readonly parent: BrowserWindow | null;
  /** The (validated) address to set up. */
  readonly url: string;
  /** Where the page opens (where the display shows it). */
  readonly scroll: WebsiteScroll;
  /** The size the page lays out at: the display's frame size. */
  readonly size: DisplaySize;
  /** The preferences of the webpage (the website partition, sandbox, ...). */
  readonly preferences: WebPreferences;
  /** The absolute paths of the frame page and its preload. */
  readonly frameIndexPath: string;
  readonly framePreloadPath: string;
  /** The rules of a website page (scrollbars, popups, navigation). */
  harden(webContents: WebContents): void;
  /** Scroll a page to a position once it is loaded. */
  scrollTo(webContents: WebContents, scroll: WebsiteScroll): void;
  /** Read where a page is scrolled to (null when it is unknown). */
  readScroll(webContents: WebContents): Promise<WebsiteScroll | null>;
  readonly log: { warn(message: string): void };
}

/** An open setup window. */
export interface SetupWindow {
  /** Resolves when the window was closed: with the position the user left the page at, or null when unknown. */
  readonly closed: Promise<WebsiteScroll | null>;
  /** Give the page a new display size (another display, a turn). */
  resize(size: DisplaySize): void;
  /**
   * Move the page to where the frame page is scrolled to (`setupFrame:scroll`).
   * @returns false when the message does not come from this window's frame page
   */
  scrolled(event: IpcSenderEvent, x: number, y: number): boolean;
  /** Close the window at once, without reading the position (the app closes it). */
  destroy(): void;
}

/**
 * The largest content size a window can have on the screen of a window.
 * @param window the window
 * @returns the work area less the window's frame
 */
function roomFor(window: BrowserWindow): DisplaySize {
  const outer = window.getBounds();
  const content = window.getContentBounds();
  const { workArea } = screen.getDisplayMatching(outer);
  return {
    width: Math.max(SETUP_MIN_SIZE.width, workArea.width - (outer.width - content.width)),
    height: Math.max(SETUP_MIN_SIZE.height, workArea.height - (outer.height - content.height)),
  };
}

/**
 * Open a page in a setup window.
 * @param options the page, its size and the rules of the website pages
 * @returns the open window
 */
export function openSetupWindow(options: SetupWindowOptions): SetupWindow {
  const { parent } = options;
  let size = options.size;
  const window = new BrowserWindow({
    ...(parent && !parent.isDestroyed() ? { parent, modal: true } : {}),
    show: false,
    title: t("website.setupTitle"),
    useContentSize: true,
    width: SETUP_MIN_SIZE.width,
    height: SETUP_MIN_SIZE.height,
    minWidth: SETUP_MIN_SIZE.width,
    minHeight: SETUP_MIN_SIZE.height,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    autoHideMenuBar: true,
    backgroundColor: "#000000",
    webPreferences: {
      preload: options.framePreloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  // No menu: no shortcuts to reload, zoom or developer tools.
  window.setMenu(null);
  window.on("page-title-updated", (event) => event.preventDefault());
  // The frame page is local and stays: no popups, no navigation.
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());

  const clip = new View();
  const page = new WebContentsView({ webPreferences: options.preferences });
  clip.addChildView(page);
  window.contentView.addChildView(clip);
  options.harden(page.webContents);
  // The title says which site is asking for a login: the window has no address bar.
  page.webContents.on("did-navigate", (_event, address) => {
    const origin = URL.parse(address)?.origin;
    if (window.isDestroyed()) return;
    window.setTitle(
      origin === undefined || origin === "null"
        ? t("website.setupTitle")
        : `${t("website.setupTitle")} – ${origin}`,
    );
  });
  // A page must not keep the window open with a "leave this page?" prompt.
  page.webContents.on("will-prevent-unload", (event) => event.preventDefault());

  // Where the frame page is scrolled to (reported by it); the page is moved by that much.
  let scroll = { x: 0, y: 0 };

  /** Clip the page to the part of the window outside the scrollbars and move it to the frame's scroll position. */
  const layout = (): void => {
    if (window.isDestroyed()) return;
    const content = window.getContentBounds();
    const visible = setupViewport(size, content);
    clip.setBounds({ x: 0, y: 0, ...visible });
    // The frame cannot be scrolled further than its page reaches (its report may be older than this size).
    const x = Math.min(scroll.x, size.width - visible.width);
    const y = Math.min(scroll.y, size.height - visible.height);
    // 0 - x rather than -x, which would be -0 at the top.
    page.setBounds({ x: 0 - x, y: 0 - y, ...size });
  };

  /** Give the window the size the page needs, as far as the screen holds it, and keep it from growing beyond. */
  const fit = (): void => {
    const outer = window.getBounds();
    const content = window.getContentBounds();
    const frame = { width: outer.width - content.width, height: outer.height - content.height };
    const target = setupContentSize(size, roomFor(window));
    window.setMaximumSize(
      size.width + SETUP_SCROLLBAR_PX + frame.width,
      size.height + SETUP_SCROLLBAR_PX + frame.height,
    );
    window.setContentSize(target.width, target.height);
    layout();
  };
  const sendSize = (): void => {
    if (!window.webContents.isDestroyed())
      window.webContents.send("setupFrame:size", size.width, size.height);
  };

  fit();
  window.center();
  // The user resizes the window: the scrollbars come and go, the page is clipped anew.
  window.on("resize", layout);
  window.webContents.on("did-finish-load", sendSize);
  window.loadFile(options.frameIndexPath).catch((error: unknown) => {
    // Closing the window while it loads aborts the load.
    if (!window.isDestroyed()) {
      options.log.warn(`The frame of the setup window could not be loaded (${errorCode(error)}).`);
    }
  });

  // Closing by the user: read the scroll position first, then close for real (destroy() emits no "close").
  let left: WebsiteScroll | null = null;
  let reading = false;
  window.on("close", (event) => {
    event.preventDefault();
    if (reading) return;
    reading = true;
    void options.readScroll(page.webContents).then((position) => {
      left = position;
      if (!window.isDestroyed()) window.destroy();
    });
  });

  const closed = new Promise<WebsiteScroll | null>((resolve) => {
    window.once("closed", () => {
      // The page of a view is not closed with its window: its renderer process would stay.
      if (!page.webContents.isDestroyed()) page.webContents.close();
      resolve(left);
    });
  });

  // A page that does not load is logged by its rules (`harden`); the user closes the empty window as usual.
  page.webContents.loadURL(options.url).then(
    () => {
      options.scrollTo(page.webContents, options.scroll);
      page.webContents.focus();
    },
    () => {},
  );
  window.show();

  return {
    closed,
    resize: (next) => {
      if (window.isDestroyed()) return;
      size = next;
      fit();
      sendSize();
    },
    scrolled: (event, x, y) => {
      if (window.isDestroyed() || event.sender !== window.webContents) return false;
      if (!isTrustedRendererFrame(event.senderFrame, options.frameIndexPath)) return false;
      scroll = { x, y };
      layout();
      return true;
    },
    destroy: () => {
      if (!window.isDestroyed()) window.destroy();
    },
  };
}
