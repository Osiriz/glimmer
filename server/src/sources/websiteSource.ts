/**
 * The website mode on the server: one web page at the display's size, captured about
 * once a second, in a browser of its own. That browser is separate from the one of the card pages: its storage
 * (cookies, local storage) is kept in the data folder across restarts and across the changes of the source, it has no
 * permissions, no service workers, and every request is checked against the address rules (`websiteAddress.ts`). A page
 * that reached a refused address anyway (a redirect, a WebSocket) is not captured any more. It runs only while the
 * website is on the display.
 *
 * The browser itself is behind {@link WebsiteBrowser} (Playwright in `chromiumBrowser.ts`), so this runs in the unit
 * tests without Chromium. What the exe's setup window does (logging in, closing a cookie banner) is not possible here:
 * the scroll position of the settings is the only setup.
 */

import type { DisplaySize } from "../../../src/shared/display/lcdRevA";
import type { RgbaImage } from "../../../src/shared/display/rgb565";
import type { AppSettings } from "../../../src/shared/settings";
import { decodePng } from "../render/pngFrame";
import type { ManagedSource } from "./sourceManager";
import { checkWebsiteAddress } from "./websiteAddress";
import { errorMessage } from "../../../src/shared/diagnostics/errorMessage";

/** One page of the website browser. */
export interface WebsitePage {
  /** Load the address; rejects when it cannot be reached. */
  goto(url: string): Promise<void>;
  /** Scroll to a position; the page tries again for a few seconds while its content is still growing. */
  scrollTo(x: number, y: number): Promise<void>;
  /** The page as PNG, at the size of the viewport. */
  screenshot(): Promise<Uint8Array>;
  /**
   * Whether the page reached an address the website mode refuses by a way the request check does not see: a step of a
   * redirect, a frame, a WebSocket (`isBlockedPageAddress`).
   */
  reachedBlockedAddress(): boolean;
  close(): Promise<void>;
}

/** The browser of the website mode: a persistent storage, no permissions, no service workers, requests checked. */
export interface WebsiteBrowser {
  newPage(size: DisplaySize, events: { readonly onCrash: () => void }): Promise<WebsitePage>;
  close(): Promise<void>;
}

/** What the website source needs. */
export interface WebsiteSourceOptions {
  /** Start the browser (it keeps its storage in the data folder). */
  readonly launch: () => Promise<WebsiteBrowser>;
  /** Where the pictures go, and the size they must have. */
  readonly display: { submit(image: RgbaImage): void; frameSize(): DisplaySize };
  readonly log: { warn(message: string): void; debug(message: string): void };
  /** Time between two captures (1 s by default: the display gets at most one picture a second). */
  readonly captureIntervalMs?: number;
  /** How long a page may take to load before it is shown as far as it got (30 s by default). */
  readonly loadTimeoutMs?: number;
  /** Shortest time between two reloads after a crash (5 s by default). */
  readonly minCrashIntervalMs?: number;
  readonly now?: () => number;
}

/**
 * Whether two byte arrays are equal.
 * @param a one
 * @param b the other
 * @returns true when length and every byte match
 */
function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  return Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(
    Buffer.from(b.buffer, b.byteOffset, b.byteLength),
  );
}

/**
 * Make the website source.
 * @param options the browser, the display and the timings
 * @returns the source
 */
export function createWebsiteSource(options: WebsiteSourceOptions): ManagedSource {
  const captureIntervalMs = options.captureIntervalMs ?? 1000;
  const loadTimeoutMs = options.loadTimeoutMs ?? 30_000;
  const minCrashIntervalMs = options.minCrashIntervalMs ?? 5000;
  const now = options.now ?? Date.now;
  let browser: WebsiteBrowser | null = null;
  let page: WebsitePage | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastFrame: Uint8Array | null = null;
  // The PNG of the last capture: an unchanged page gives the same bytes, which then need not be decoded.
  let lastPng: Uint8Array | null = null;
  let lastCrashAt = Number.NEGATIVE_INFINITY;
  // The page that was found on a refused address; it is not captured again (logged once per page).
  let blockedPage: WebsitePage | null = null;
  let shown = false;
  // Bumped by every hide and every new page: a signal of a page that was replaced meanwhile is ignored.
  let generation = 0;

  /**
   * Open a page and load the address into it.
   * @param url the address
   * @param scroll where to scroll to once it is loaded, null for the top
   * @returns resolves once the page has loaded, or after the load timeout
   * @throws Error when the page cannot be reached
   */
  const openPage = async (url: string, scroll: { x: number; y: number } | null): Promise<void> => {
    const mine = ++generation;
    const opened = await (browser as WebsiteBrowser).newPage(options.display.frameSize(), {
      onCrash: () => crashed(mine, url, scroll),
    });
    if (mine !== generation) {
      // It crashed, or the source was hidden, while it was being opened: a newer page (or none) is the current one.
      opened.close().catch(() => undefined);
      return;
    }
    page = opened;
    lastFrame = null;
    lastPng = null;
    const loading = opened.goto(url);
    // Failing late (after the wait, or replaced by the next page) has nobody left to tell.
    loading.catch(() => undefined);
    let waitTimer: ReturnType<typeof setTimeout> | undefined;
    const waited = new Promise<void>((resolve) => {
      waitTimer = setTimeout(resolve, loadTimeoutMs);
    });
    try {
      await Promise.race([loading, waited]);
    } catch (error) {
      // The system's message names the address, which may carry a token in its query.
      throw new Error("The page could not be loaded.", { cause: error });
    } finally {
      clearTimeout(waitTimer);
    }
    if (scroll !== null && (scroll.x !== 0 || scroll.y !== 0)) {
      opened.scrollTo(scroll.x, scroll.y).catch(() => undefined);
    }
  };

  /**
   * The page crashed: replace it, unless it crashed a moment ago already.
   * @param mine the generation of the page that crashed
   * @param url the address
   * @param scroll the scroll position
   */
  const crashed = (mine: number, url: string, scroll: { x: number; y: number } | null): void => {
    if (mine !== generation) return;
    generation++;
    page?.close().catch(() => undefined);
    page = null;
    if (now() - lastCrashAt < minCrashIntervalMs) {
      options.log.warn("The website page crashed again within 5 s; not reloading.");
      return;
    }
    lastCrashAt = now();
    options.log.warn("The website page crashed; reloading.");
    openPage(url, scroll).catch(() => {
      options.log.warn("The website page could not be reloaded.");
    });
  };

  // Whether the last capture failed (it was reported then).
  let captureFailed = false;

  /**
   * Capture the page, and hand a changed picture on.
   * @returns resolves once the capture is done
   */
  const capture = async (): Promise<void> => {
    const current = page;
    if (!current) return;
    if (current === blockedPage) return;
    if (current.reachedBlockedAddress()) {
      blockedPage = current;
      options.log.warn("The website reached an address of the server itself; it is not shown any more.");
      return;
    }
    try {
      const png = await current.screenshot();
      if (current !== page) return;
      if (lastPng && equalBytes(lastPng, png)) {
        captureFailed = false;
        return;
      }
      const image = decodePng(png);
      captureFailed = false;
      lastPng = png;
      const data = new Uint8Array(image.data.buffer, image.data.byteOffset, image.data.byteLength);
      if (lastFrame && equalBytes(lastFrame, data)) return;
      lastFrame = data;
      options.display.submit({ data, width: image.width, height: image.height });
    } catch (error) {
      // The first failure of a series is worth a warning (the display keeps the old picture), the rest is noise.
      options.log[captureFailed ? "debug" : "warn"](`Website capture failed (${errorMessage(error)}).`);
      captureFailed = true;
    }
  };

  /**
   * Arm the next capture.
   * @param run the capture loop this belongs to
   */
  const arm = (run: number): void => {
    timer = setTimeout(() => {
      void capture().then(() => {
        if (shown && run === loop) arm(run);
      });
    }, captureIntervalMs);
  };
  // Bumped by every show: the loop of an earlier show ends.
  let loop = 0;

  const hide = async (): Promise<void> => {
    if (!shown) return;
    shown = false;
    generation++;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    const closing = [page?.close(), browser?.close()];
    page = null;
    browser = null;
    await Promise.allSettled(closing);
  };

  return {
    show: async (settings: AppSettings) => {
      const url = checkWebsiteAddress(settings.websiteUrl);
      // The saved position belongs to the address it was saved for.
      const saved = settings.websiteScroll;
      const scroll = saved !== null && saved.url === url ? { x: saved.x, y: saved.y } : null;
      shown = true;
      try {
        browser = await options.launch();
        await openPage(url, scroll);
      } catch (error) {
        await hide();
        throw error;
      }
      arm(++loop);
    },
    hide,
    shutdown: hide,
    ready: async (settings) => {
      try {
        checkWebsiteAddress(settings.websiteUrl);
        return true;
      } catch {
        return false;
      }
    },
  };
}
