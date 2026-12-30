/**
 * The card page of a source in headless Chromium: the server's `SourceHost`, the
 * counterpart of the exe's `TemplateHost`. It loads the template's `index.html` from the file system, hands it the
 * cards of the source (checked against the source's schema first, the latest one replayed after every load),
 * reports when the page painted one and captures the page as RGBA.
 *
 * The browser itself is behind {@link CardBrowser} (Playwright in `chromiumBrowser.ts`), so this class runs in the
 * unit tests without Chromium. A crashed page is replaced by a new one; one that crashes again within 5 s is replaced
 * after a growing wait (`reloadBackoff.ts`), so it does not loop and comes back on its own.
 */

import { pathToFileURL } from "node:url";
import type { SourceHost } from "../../../src/sourcekit/host/templateSourceIpc";
import type { WebsiteCaptureResult } from "../../../src/shared/ipc";
import type { DisplaySize } from "../../../src/shared/display/panelDriver";
import { shapeCause } from "../../../src/core/http";
import { decodePng } from "./pngFrame";
import { ReloadBackoff } from "./reloadBackoff";
import { errorMessage } from "../../../src/shared/diagnostics/errorMessage";
import { redactPaths } from "../../../src/shared/diagnostics/redactPaths";

/** The card schema of a source (the exe's `CardSchema` of `templateView.ts`, which the server cannot import). */
export interface CardSchema {
  safeParse(value: unknown): {
    readonly success: boolean;
    readonly data?: unknown;
    readonly error?: Parameters<typeof shapeCause>[0] | undefined;
  };
}

/** One card page in the browser. */
export interface CardPage {
  /** Load the page (a `file:` URL). */
  goto(url: string): Promise<void>;
  /** Hand a card to the page's `templateBridge` handler. */
  deliver(card: unknown): Promise<void>;
  /** The page as PNG, at the size of the viewport. */
  screenshot(): Promise<Uint8Array>;
  /** Give the page another size (the display was turned). */
  setViewport(size: DisplaySize): Promise<void>;
  close(): Promise<void>;
}

/** What a new page reports. */
export interface CardPageEvents {
  /** The page called `templateBridge.rendered()`. */
  readonly onRendered: () => void;
  /** The page's renderer process crashed. */
  readonly onCrash: () => void;
  /** A script of the page failed. */
  readonly onError: (message: string) => void;
}

/** Opens card pages: every page without network, in the time zone and language of the server. */
export interface CardBrowser {
  newPage(size: DisplaySize, events: CardPageEvents, round?: boolean): Promise<CardPage>;
}

/** What a {@link ChromiumCardHost} needs. */
export interface ChromiumCardHostOptions {
  readonly browser: CardBrowser;
  /** Absolute path of the template's index.html. */
  readonly indexPath: string;
  /** Schema every card must match before it reaches the page (a card that does not is dropped). */
  readonly cardSchema: CardSchema;
  /** The display's frame size in its current orientation. */
  readonly size: () => DisplaySize;
  /** Whether the display is round; asked when a page opens (another display opens a new one). */
  readonly round?: () => boolean;
  /** The page painted a card: the engine captures it now. */
  readonly onRendered: () => void;
  readonly log: { warn(message: string): void; debug(message: string): void };
  /** A page that crashes sooner than this after its reload is loaded again only after a wait (default 5 s). */
  readonly minCrashIntervalMs?: number;
  readonly now?: () => number;
}

/** A source's card page in headless Chromium. */
export class ChromiumCardHost implements SourceHost {
  private readonly options: ChromiumCardHostOptions;
  private readonly backoff: ReloadBackoff;
  /** The next try to load a page that crashed or could not be loaded again. */
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private page: CardPage | null = null;
  private opening: Promise<void> | null = null;
  private pageReady = false;
  /** Whether the last capture failed (it was reported then). */
  private captureFailed = false;
  /** Whether the last card could not be delivered (it was reported then). */
  private deliveryFailed = false;
  private lastCard: unknown = null;
  /** Why the last card was rejected (it was reported then); a source sends one with every poll. */
  private lastRejection: string | null = null;
  /** The previous captured frame, to report "unchanged". */
  private lastFrame: Uint8Array | null = null;
  /** Counts the pages: a callback of a page that was replaced meanwhile is ignored. */
  private generation = 0;

  /** @param options the browser, template, schema and callbacks */
  constructor(options: ChromiumCardHostOptions) {
    this.options = options;
    this.backoff = new ReloadBackoff(options.minCrashIntervalMs ?? 5000, options.now ?? Date.now);
  }

  /**
   * The server delivers the "painted" signal of its pages itself (`onRendered`), not over the IPC relay of
   * `TemplateSourceIpc`, so no IPC sender is ever the page.
   * @returns false
   */
  isTemplateContents(): boolean {
    return false;
  }

  /**
   * Open the page (if needed) and load the template; the latest card is replayed once it loaded.
   * @returns resolves once the page is loaded
   * @throws Error when the page cannot be opened or loaded
   */
  open(): Promise<void> {
    if (this.page) return Promise.resolve();
    if (this.opening) return this.opening;
    const opening = this.load().finally(() => {
      if (this.opening === opening) this.opening = null;
    });
    this.opening = opening;
    return opening;
  }

  /** Close the page; the card and the previous frame are forgotten. */
  close(): void {
    this.generation++;
    this.lastCard = null;
    // A load that is still running belongs to the closed page: the next open starts its own.
    this.opening = null;
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.discardPage();
  }

  /**
   * Hand a card to the page (replayed after a load). It is checked against the source's schema first: the page only
   * ever receives data of the expected shape and size.
   * @param card the card to render
   * @returns false when the card was rejected
   */
  sendCard(card: unknown): boolean {
    const parsed = this.options.cardSchema.safeParse(card);
    if (!parsed.success) {
      const cause = (parsed.error && shapeCause(parsed.error)) ?? "unknown";
      if (cause !== this.lastRejection) {
        this.lastRejection = cause;
        this.options.log.warn(`Template card rejected: it does not match its schema (${cause}).`);
      }
      return false;
    }
    this.lastRejection = null;
    this.lastCard = parsed.data;
    this.flush();
    return true;
  }

  /**
   * Give the page the display's size (after a turn between portrait and landscape).
   * @param size the frame size in the new orientation
   */
  resize(size: DisplaySize): void {
    this.lastFrame = null;
    this.page?.setViewport(size).catch((error: unknown) => {
      this.options.log.warn(`Template page could not be resized (${errorMessage(error)}).`);
    });
  }

  /**
   * Capture the page.
   * @returns the frame as RGBA, `{changed: false}` when it equals the previous one, null without a loaded page or
   *   when the screenshot failed
   */
  async capture(): Promise<WebsiteCaptureResult | null> {
    const page = this.page;
    if (!page || !this.pageReady) return null;
    let image;
    try {
      image = decodePng(await page.screenshot());
    } catch (error) {
      // The first failure of a series is worth a warning (the display keeps the old picture), the rest is noise.
      this.options.log[this.captureFailed ? "debug" : "warn"](
        `Template page capture failed (${errorMessage(error)}).`,
      );
      this.captureFailed = true;
      return null;
    }
    this.captureFailed = false;
    if (page !== this.page) return null;
    const data = new Uint8Array(image.data.buffer, image.data.byteOffset, image.data.byteLength);
    if (this.lastFrame && equalBytes(this.lastFrame, data)) return { changed: false };
    this.lastFrame = data;
    return { changed: true, width: image.width, height: image.height, data };
  }

  /** Open a page and load the template into it. */
  private async load(): Promise<void> {
    const generation = ++this.generation;
    let errorReported = false;
    const events: CardPageEvents = {
      onRendered: () => {
        if (generation === this.generation) this.options.onRendered();
      },
      onCrash: () => {
        if (generation === this.generation) this.crashed();
      },
      onError: (message) => {
        if (errorReported) return;
        errorReported = true;
        this.options.log.warn(`A script of the template page failed (${redactPaths(message)}).`);
      },
    };
    const round = this.options.round?.() === true;
    const page = await this.options.browser.newPage(this.options.size(), events, round);
    if (generation !== this.generation) {
      // A close() came while the page opened.
      await page.close().catch(() => undefined);
      return;
    }
    this.page = page;
    this.pageReady = false;
    try {
      await page.goto(pathToFileURL(this.options.indexPath).href);
    } catch (error) {
      if (generation === this.generation) this.discardPage();
      throw error;
    }
    if (generation !== this.generation) return;
    this.pageReady = true;
    this.flush();
  }

  /** The page crashed: replace it, after a wait when it crashed a moment ago already. */
  private crashed(): void {
    this.generation++;
    this.discardPage();
    const waitMs = this.backoff.crashed();
    if (waitMs > 0) {
      this.reloadLater("Template page crashed again", waitMs);
      return;
    }
    this.options.log.warn("Template page crashed; reloading.");
    this.reload();
  }

  /** Load the page again; when that fails, another try follows. */
  private reload(): void {
    const opening = this.open();
    const generation = this.generation;
    opening.catch((error: unknown) => {
      if (generation !== this.generation) return;
      this.reloadLater(
        `Template page could not be reloaded (${redactPaths(errorMessage(error))})`,
        this.backoff.failed(),
      );
    });
  }

  /**
   * Log what happened and load the page again after a wait.
   * @param what what happened
   * @param waitMs the wait
   */
  private reloadLater(what: string, waitMs: number): void {
    this.options.log.warn(`${what}; the display keeps the old picture, next try in ${waitMs / 1000} s.`);
    this.retryTimer = setTimeout(() => this.reload(), waitMs);
  }

  /** Forget the page and close it in the background. */
  private discardPage(): void {
    const page = this.page;
    this.page = null;
    this.pageReady = false;
    this.lastFrame = null;
    page?.close().catch(() => undefined);
  }

  /** Hand the latest card to a loaded page. */
  private flush(): void {
    const page = this.page;
    if (!page || !this.pageReady || !this.lastCard) return;
    page.deliver(this.lastCard).then(
      () => {
        this.deliveryFailed = false;
      },
      (error: unknown) => {
        // Like the captures: a source delivers every few seconds, only the first failure of a series is a warning.
        this.options.log[this.deliveryFailed ? "debug" : "warn"](
          `Template card could not be delivered (${errorMessage(error)}).`,
        );
        this.deliveryFailed = true;
      },
    );
  }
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
