/**
 * The website mode on the server: one web page at the display's size, captured about
 * once a second, in a browser of its own. That browser is separate from the one of the card pages: its storage
 * (cookies, local storage) is kept in the data folder across restarts and across the changes of the source, it has no
 * permissions, no service workers, and every request is checked against the address rules (`websiteAddress.ts`). A page
 * that reached a refused address anyway (a redirect, a WebSocket) is not captured any more. It runs only while the
 * website is on the display. A page or a browser that ends on its own is started again (`reloadBackoff.ts`).
 *
 * The browser itself is behind {@link WebsiteBrowser} (Playwright in `chromiumBrowser.ts`), so this runs in the unit
 * tests without Chromium. What the setup window of the Windows app does (logging in, closing a cookie banner) goes
 * through `remote` of the source: the page on the display itself is set up (`websiteSetup.ts`).
 */

import type { DisplaySize } from "../../../src/shared/display/panelDriver";
import type { RgbaImage } from "../../../src/shared/display/rgb565";
import { WebsiteScrollSchema } from "../../../src/shared/settings";
import type { AppSettings } from "../../../src/shared/settings";
import { decodePng } from "../render/pngFrame";
import { ReloadBackoff } from "../render/reloadBackoff";
import type { ManagedSource } from "./sourceManager";
import { checkWebsiteAddress } from "./websiteAddress";
import type { SetupInput } from "./websiteSetup";
import { errorMessage } from "../../../src/shared/diagnostics/errorMessage";

/** One page of the website browser. */
export interface WebsitePage {
  /** Load the address and give the HTTP status, if there is one; rejects when it cannot be reached. */
  goto(url: string): Promise<number | undefined>;
  /** Scroll to a position; the page tries again for a few seconds while its content is still growing. */
  scrollTo(x: number, y: number): Promise<void>;
  /** Where the page is scrolled to, as the page says it (not checked). */
  scrollPosition(): Promise<unknown>;
  /** Click, scroll or type, as a visitor of the page does. */
  input(input: SetupInput): Promise<void>;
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
  /** Start the browser (it keeps its storage in the data folder); `onLost` is called when it ends on its own. */
  readonly launch: (onLost: () => void) => Promise<WebsiteBrowser>;
  /** Where the pictures go, and the size they must have. */
  readonly display: { submit(image: RgbaImage): void; frameSize(): DisplaySize };
  readonly log: { info(message: string): void; warn(message: string): void; debug(message: string): void };
  /** Time between two captures (1 s by default: the display gets at most one picture a second). */
  readonly captureIntervalMs?: number;
  /** How long a page may take to load before it is shown as far as it got (30 s by default). */
  readonly loadTimeoutMs?: number;
  /** A page that crashes sooner than this after its reload is loaded again only after a wait (5 s by default). */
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
 * Why a page could not be loaded. The browser's message names the address, which may carry a token in its query, so only
 * its error code is taken.
 * @param error what the browser reported
 * @returns the code in brackets with a space before it, or nothing when there is none
 */
function loadFailure(error: unknown): string {
  const code = /net::ERR_[A-Z0-9_]+/.exec(errorMessage(error))?.[0];
  return code === undefined ? "" : ` (${code})`;
}

/** An address and where the page is scrolled to once it is loaded (null for the top). */
interface Target {
  readonly url: string;
  readonly scroll: { readonly x: number; readonly y: number } | null;
}

/**
 * Make the website source.
 * @param options the browser, the display and the timings
 * @returns the source
 */
export function createWebsiteSource(options: WebsiteSourceOptions): ManagedSource {
  const captureIntervalMs = options.captureIntervalMs ?? 1000;
  const loadTimeoutMs = options.loadTimeoutMs ?? 30_000;
  const backoff = new ReloadBackoff(options.minCrashIntervalMs ?? 5000, options.now ?? Date.now);
  let browser: WebsiteBrowser | null = null;
  let page: WebsitePage | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastFrame: Uint8Array | null = null;
  // The PNG of the last capture: an unchanged page gives the same bytes, which then need not be decoded.
  let lastPng: Uint8Array | null = null;
  // The next try to load a page that ended on its own.
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  // What the log said about the last load: the rotation loads the same page again and again.
  let lastLoadWarning: string | null = null;
  // The page that was found on a refused address; it is not captured again (logged once per page).
  let blockedPage: WebsitePage | null = null;
  let shown = false;
  // Bumped by every hide and every new page: a signal of a page that was replaced meanwhile is ignored.
  let generation = 0;

  /**
   * Log what is wrong with a page that was loaded, unless the last load ended in the same way.
   * @param warning the text, null for a load without a problem
   */
  const reportLoad = (warning: string | null): void => {
    if (warning !== null && warning !== lastLoadWarning) options.log.warn(warning);
    lastLoadWarning = warning;
  };

  /**
   * Open a page (in a new browser when none runs) and load the address into it.
   * @param target the address and the scroll position
   * @returns resolves once the page has loaded, or after the load timeout
   * @throws Error when the browser cannot be started or the page cannot be reached
   */
  const openPage = async (target: Target): Promise<void> => {
    const mine = ++generation;
    if (browser === null) {
      const launched: WebsiteBrowser = await options.launch(() => {
        if (browser === launched) lost(target);
      });
      if (mine !== generation) {
        // The source was hidden while its browser started.
        launched.close().catch(() => undefined);
        return;
      }
      browser = launched;
    }
    const opened = await browser.newPage(options.display.frameSize(), {
      onCrash: () => {
        if (mine === generation) ended("The website page crashed", target);
      },
    });
    if (mine !== generation) {
      // It crashed, or the source was hidden, while it was being opened: a newer page (or none) is the current one.
      opened.close().catch(() => undefined);
      return;
    }
    page = opened;
    lastFrame = null;
    lastPng = null;
    const loading = opened.goto(target.url);
    // Failing late (after the wait, or replaced by the next page) has nobody left to tell; the timeout was logged.
    loading.catch(() => undefined);
    let waitTimer: ReturnType<typeof setTimeout> | undefined;
    const waited = new Promise<"timeout">((resolve) => {
      waitTimer = setTimeout(() => resolve("timeout"), loadTimeoutMs);
    });
    let loaded: number | "timeout" | undefined;
    try {
      loaded = await Promise.race([loading, waited]);
    } catch (error) {
      throw new Error(`The page could not be loaded${loadFailure(error)}.`, { cause: error });
    } finally {
      clearTimeout(waitTimer);
    }
    if (loaded === "timeout") {
      reportLoad(
        `The website did not finish loading within ${loadTimeoutMs / 1000} s; it is shown as far as it got.`,
      );
    } else {
      reportLoad(
        loaded !== undefined && loaded >= 400 ? `The website answered with the HTTP status ${loaded}.` : null,
      );
    }
    const { scroll } = target;
    if (scroll !== null && (scroll.x !== 0 || scroll.y !== 0)) {
      opened.scrollTo(scroll.x, scroll.y).catch(() => undefined);
    }
  };

  /** Forget the page and close it in the background; a planned reload is called off. */
  const discardPage = (): void => {
    generation++;
    clearTimeout(retryTimer);
    page?.close().catch(() => undefined);
    page = null;
  };

  /**
   * The browser ended on its own: a new one is started with the page.
   * @param target the address and the scroll position
   */
  const lost = (target: Target): void => {
    browser = null;
    ended("The website browser ended unexpectedly", target);
  };

  /**
   * The page ended on its own: replace it, after a wait when that happened a moment ago already.
   * @param what what happened, for the log
   * @param target the address and the scroll position
   */
  const ended = (what: string, target: Target): void => {
    discardPage();
    const waitMs = backoff.crashed();
    if (waitMs > 0) {
      reloadLater(`${what} again`, waitMs, target);
      return;
    }
    options.log.warn(`${what}; reloading.`);
    reload(target);
  };

  /**
   * Load the page again; when that fails, another try follows.
   * @param target the address and the scroll position
   */
  const reload = (target: Target): void => {
    const opening = openPage(target);
    const mine = generation;
    opening.catch((error: unknown) => {
      if (mine !== generation) return;
      discardPage();
      reloadLater(`The website page could not be reloaded${loadFailure(error)}`, backoff.failed(), target);
    });
  };

  /**
   * Log what happened and load the page again after a wait.
   * @param what what happened
   * @param waitMs the wait
   * @param target the address and the scroll position
   */
  const reloadLater = (what: string, waitMs: number, target: Target): void => {
    options.log.warn(`${what}; the display keeps the old picture, next try in ${waitMs / 1000} s.`);
    retryTimer = setTimeout(() => reload(target), waitMs);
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
    clearTimeout(retryTimer);
    const closing = [page?.close(), browser?.close()];
    page = null;
    browser = null;
    await Promise.allSettled(closing);
  };

  return {
    remote: {
      picture: async () => (page === null || page.reachedBlockedAddress() ? null : page.screenshot()),
      input: async (input) => {
        if (page !== null && !page.reachedBlockedAddress()) await page.input(input);
      },
      scrollPosition: async () => {
        const position = WebsiteScrollSchema.safeParse(await page?.scrollPosition());
        return position.success ? position.data : null;
      },
    },
    show: async (settings: AppSettings) => {
      const url = checkWebsiteAddress(settings.websiteUrl);
      // The saved position belongs to the address it was saved for.
      const saved = settings.websiteScroll;
      const scroll = saved !== null && saved.url === url ? { x: saved.x, y: saved.y } : null;
      shown = true;
      try {
        await openPage({ url, scroll });
      } catch (error) {
        await hide();
        throw error;
      }
      arm(++loop);
      options.log.info("Website started.");
    },
    hide,
    shutdown: hide,
    usableModes: async (settings) => {
      try {
        checkWebsiteAddress(settings.websiteUrl);
        return ["website"];
      } catch {
        return [];
      }
    },
  };
}
