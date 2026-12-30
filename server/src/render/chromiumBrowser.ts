/**
 * Headless Chromium through Playwright: the {@link CardBrowser} of the card
 * pages. One browser, one context for every card page: no network but `file:` (like the exe's template partition),
 * no permissions, no service workers, the time zone of `TZ` and the language of `LANG`. The sandbox
 * stays on: the image runs as a non-root user with Playwright's seccomp profile.
 *
 * The page's `window.templateBridge` is the exe's template preload rebuilt as an init script: `onCard` replays the
 * latest card, `rendered()` calls an exposed binding. The page itself is the same `index.html` and `card.js` as in
 * the exe.
 *
 * Only glue to Playwright: the logic around it is in `chromiumCardHost.ts` and tested there; this file needs a
 * real Chromium and is checked by the integration tests and the image's smoke test.
 */

import { chromium } from "playwright-core";
import type { BrowserContext, Page } from "playwright-core";
import type { DisplaySize } from "../../../src/shared/display/panelDriver";
import { isAllowedWebsiteRequest, isBlockedPageAddress } from "../sources/websiteAddress";
import type { SetupInput } from "../sources/websiteSetup";
import type { WebsiteBrowser } from "../sources/websiteSource";
import type { CardBrowser, CardPage, CardPageEvents } from "./chromiumCardHost";

/** A started browser. */
export interface RunningCardBrowser extends CardBrowser {
  /** The Chromium version, for the log. */
  readonly version: string;
  close(): Promise<void>;
}

/** How the card pages are set up. */
export interface CardBrowserOptions {
  /** IANA time zone of the pages (`TZ`); absent means Chromium's default (UTC in the image). */
  readonly timezoneId?: string;
  /** BCP 47 language of the pages (`LANG`). */
  readonly locale: string;
}

/** How long a screenshot may take before it counts as failed (the exe's capture limit). */
const SCREENSHOT_TIMEOUT_MS = 2000;

/**
 * A screenshot function of a page: the viewport as PNG, straight through the DevTools protocol with
 * `optimizeForSpeed` (a light compression). Playwright's `page.screenshot` compresses hard, which costs Chromium
 * about four times the CPU per frame for the same pixels; the PNG is decoded again at once, so its size does not matter.
 * @param context the context of the page
 * @param page the page
 * @returns the screenshot function; it fails after {@link SCREENSHOT_TIMEOUT_MS}
 */
async function fastScreenshot(context: BrowserContext, page: Page): Promise<() => Promise<Uint8Array>> {
  const session = await context.newCDPSession(page);
  return async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error("The screenshot timed out.")), SCREENSHOT_TIMEOUT_MS);
    });
    try {
      const { data } = await Promise.race([
        session.send("Page.captureScreenshot", { format: "png", optimizeForSpeed: true }),
        timeout,
      ]);
      return Buffer.from(data, "base64");
    } finally {
      clearTimeout(timer);
    }
  };
}

// Runs in the page before its own scripts. A string, not a function: it is page code, not Node code. A page lives as
// long as the display keeps its shape, so whether it is round is fixed in the script.
const bridgeScript = (round: boolean): string => `(() => {
  let latest = null;
  let handler = null;
  Object.defineProperty(window, "glimmerCard", {
    value: (card) => {
      latest = card;
      if (handler) handler(card);
    },
  });
  Object.defineProperty(window, "templateBridge", {
    value: Object.freeze({
      onCard(callback) {
        handler = callback;
        if (latest) callback(latest);
      },
      rendered() {
        void window.glimmerRendered();
      },
      onRound(callback) {
        callback(${round});
      },
    }),
  });
})();`;

/**
 * Watch for the end of a browser that nobody asked for (killed for its memory, crashed). Playwright then reports no
 * crash of the pages, only their end.
 * @param onLost called once when the browser ended on its own
 * @returns `ended` for the events of the browser, and `closing` to call before it is closed on purpose
 */
function watchEnd(onLost: () => void): { readonly ended: () => void; readonly closing: () => void } {
  let over = false;
  return {
    ended: () => {
      if (over) return;
      over = true;
      onLost();
    },
    closing: () => {
      over = true;
    },
  };
}

/**
 * Start Chromium for the card pages.
 * @param options time zone and language of the pages
 * @param onLost called once when Chromium ends without a `close()`
 * @returns the browser
 */
export async function launchCardBrowser(
  options: CardBrowserOptions,
  onLost: () => void = () => undefined,
): Promise<RunningCardBrowser> {
  const browser = await chromium.launch({ chromiumSandbox: true });
  const context = await browser.newContext({
    viewport: { width: 320, height: 480 },
    deviceScaleFactor: 1,
    locale: options.locale,
    serviceWorkers: "block",
    acceptDownloads: false,
    ...(options.timezoneId === undefined ? {} : { timezoneId: options.timezoneId }),
  });
  const end = watchEnd(onLost);
  browser.on("disconnected", end.ended);
  context.on("close", end.ended);
  // Card pages need no network at all, like the exe's template partition.
  await context.route("**/*", (route) =>
    route.request().url().startsWith("file:") ? route.continue() : route.abort(),
  );

  return {
    version: browser.version(),
    close: () => {
      end.closing();
      return browser.close();
    },
    newPage: async (size: DisplaySize, events: CardPageEvents, round = false): Promise<CardPage> => {
      const page = await context.newPage();
      await page.setViewportSize(size);
      await page.exposeBinding("glimmerRendered", () => events.onRendered());
      await page.addInitScript({ content: bridgeScript(round) });
      page.on("crash", () => events.onCrash());
      page.on("pageerror", (error) => events.onError(error.message));
      const screenshot = await fastScreenshot(context, page);
      return {
        goto: async (url) => {
          await page.goto(url);
        },
        deliver: async (card) => {
          await page.evaluate((value) => {
            (globalThis as unknown as { glimmerCard(card: unknown): void }).glimmerCard(value);
          }, card);
        },
        screenshot,
        setViewport: (next) => page.setViewportSize(next),
        close: () => page.close(),
      };
    },
  };
}

/** How the browser of the website mode is set up. */
export interface WebsiteBrowserOptions {
  /** The folder of its storage (cookies, local storage); it lives in the data folder. */
  readonly profileDir: string;
  /** IANA time zone of the pages (`TZ`). */
  readonly timezoneId?: string;
  /** BCP 47 language of the pages (`LANG`). */
  readonly locale: string;
}

/**
 * Enter something into a page.
 * @param page the page
 * @param input what to enter
 */
async function enter(page: Page, input: SetupInput): Promise<void> {
  switch (input.type) {
    case "click":
      await page.mouse.click(input.x, input.y);
      break;
    case "wheel":
      await page.mouse.move(input.x, input.y);
      await page.mouse.wheel(input.dx, input.dy);
      break;
    case "text":
      await page.keyboard.type(input.text);
      break;
    case "key":
      await page.keyboard.press(input.key);
      break;
  }
}

/**
 * Start the browser of the website mode: a persistent storage of its own, apart from the card pages' browser, no
 * permissions, no service workers, and every request checked against the address rules. Closing it keeps the storage
 * on disk.
 *
 * `route` sees only the first address of a redirect and no WebSocket, and nothing a service worker answers (Playwright's
 * documentation). Service workers are blocked; every request (each step of a redirect is one), every WebSocket and
 * every frame is watched, and a page that reached a refused address says so (`reachedBlockedAddress`).
 * @param options the storage folder, time zone and language
 * @param onLost called once when the browser ends without a `close()`
 * @returns the browser
 */
export async function launchWebsiteBrowser(
  options: WebsiteBrowserOptions,
  onLost: () => void = () => undefined,
): Promise<WebsiteBrowser> {
  const context = await chromium.launchPersistentContext(options.profileDir, {
    chromiumSandbox: true,
    viewport: { width: 320, height: 480 },
    deviceScaleFactor: 1,
    locale: options.locale,
    permissions: [],
    acceptDownloads: false,
    serviceWorkers: "block",
    ...(options.timezoneId === undefined ? {} : { timezoneId: options.timezoneId }),
  });
  const end = watchEnd(onLost);
  context.on("close", end.ended);
  await context.route("**/*", (route) =>
    isAllowedWebsiteRequest(route.request().url()) ? route.continue() : route.abort(),
  );
  return {
    close: () => {
      end.closing();
      return context.close();
    },
    newPage: async (size, events) => {
      const page = await context.newPage();
      await page.setViewportSize(size);
      page.on("crash", () => events.onCrash());
      // Links stay in the page: a popup is closed at once.
      page.on("popup", (popup) => void popup.close());
      let blocked = false;
      const watch = (url: string): void => {
        if (isBlockedPageAddress(url)) blocked = true;
      };
      page.on("request", (request) => watch(request.url()));
      page.on("websocket", (socket) => watch(socket.url()));
      const screenshot = await fastScreenshot(context, page);
      return {
        goto: async (url) => {
          return (await page.goto(url, { waitUntil: "load" }))?.status();
        },
        // A page that builds its content after loading is not long enough at first: try again for a few seconds.
        scrollTo: async (x, y) => {
          // Page code as a string, like the bridge script; the numbers are whole numbers of the settings schema.
          const left = Math.trunc(x);
          const top = Math.trunc(y);
          await page.evaluate(`(() => {
            const end = performance.now() + 5000;
            const go = () => {
              window.scrollTo(${left}, ${top});
              if ((Math.abs(window.scrollX - ${left}) > 1 || Math.abs(window.scrollY - ${top}) > 1) && performance.now() < end) setTimeout(go, 250);
            };
            go();
          })()`);
        },
        scrollPosition: () =>
          page.evaluate(
            "({ x: Math.max(0, Math.round(window.scrollX)), y: Math.max(0, Math.round(window.scrollY)) })",
          ),
        input: (input) => enter(page, input),
        screenshot,
        reachedBlockedAddress: () =>
          blocked || page.frames().some((frame) => isBlockedPageAddress(frame.url())),
        close: () => page.close(),
      };
    },
  };
}
