/** What the RSS form asks of the main process. */

import { cardBridge, invokeSource, sendToSource } from "../../../sourcekit/options/cardBridge";
import type { IpcArgs } from "../../../shared/ipc";
import type { RssPageSeconds } from "../model";

export const rss = {
  ...cardBridge("rss"),
  // Check a feed address (reachable, a valid feed); parse the answer with RssCheckSchema.
  check: (address: string) => invokeSource("rss:check", address),
  // Open the template and start polling the feeds (the addresses are re-validated in main).
  start: (...args: IpcArgs<"rss:start">) => invokeSource("rss:start", ...args),
  // Recolour the card (the two accent positions and the theme).
  setStyle: (...args: IpcArgs<"rss:setStyle">) => sendToSource("rss:setStyle", ...args),
  // Change how many seconds a page of entries stays on the screen.
  setPageSeconds: (seconds: RssPageSeconds) => sendToSource("rss:setPageSeconds", seconds),
};
