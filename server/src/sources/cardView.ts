/**
 * The page of a card source and its way to the display: the {@link ChromiumCardHost}
 * that loads the card page and the {@link CaptureFeed} that captures it whenever it painted a card and hands the
 * picture to the display. Every card source (the exe's modules, the gallery) is made of one.
 */

import type { DisplaySize } from "../../../src/shared/display/panelDriver";
import type { RgbaImage } from "../../../src/shared/display/rgb565";
import { CaptureFeed } from "../engine/captureFeed";
import { ChromiumCardHost } from "../render/chromiumCardHost";
import type { CardBrowser, ChromiumCardHostOptions } from "../render/chromiumCardHost";

/** What a card view needs. */
export interface CardViewOptions {
  readonly browser: CardBrowser;
  /** Absolute path of the card page's index.html. */
  readonly indexPath: string;
  readonly cardSchema: ChromiumCardHostOptions["cardSchema"];
  /** Where the pictures go, and the size they must have. */
  readonly display: {
    submit(image: RgbaImage): void;
    frameSize(): DisplaySize;
    readonly capabilities?: { readonly round?: true };
  };
  readonly log: { warn(message: string): void; debug(message: string): void };
}

/** A card page and its feed. */
export interface CardView {
  readonly host: ChromiumCardHost;
  readonly feed: CaptureFeed;
}

/**
 * Make a card page and connect what it paints to the display.
 * @param options the browser, the page, the card schema and the display
 * @returns the host (not opened yet) and the feed
 */
export function createCardView(options: CardViewOptions): CardView {
  // The host reports a painted card to the feed, the feed captures the host: the feed is made first.
  let host!: ChromiumCardHost;
  const feed = new CaptureFeed({
    capture: () => host.capture(),
    // A page that was closed meanwhile is not captured (the host finds no page), so nothing of it reaches the display.
    submit: (image) => options.display.submit(image),
    log: options.log,
  });
  host = new ChromiumCardHost({
    browser: options.browser,
    indexPath: options.indexPath,
    cardSchema: options.cardSchema,
    size: () => options.display.frameSize(),
    round: () => options.display.capabilities?.round === true,
    // A page that is closed reports nothing any more (the host drops it).
    onRendered: () => feed.request(),
    log: options.log,
  });
  return { host, feed };
}
