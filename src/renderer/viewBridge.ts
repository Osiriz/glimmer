/**
 * Which page backs a content mode: the website or one of the template views (one
 * per template source). All of them expose the same capture call, so the capture
 * code does not care which is active. All of them render offscreen at the display
 * size (D53, D54); none sits in the main window.
 */

import { viewLayout, websiteCapture } from "./elements";
import { cardBridge } from "../sourcekit/options/cardBridge";
import { cardSource } from "../shared/settings";
import type { ScreenModeSetting } from "../shared/settings";

/** The call every view bridge offers. */
interface ViewBridge {
  capture(): Promise<unknown>;
}

/**
 * The bridge of the view that belongs to a mode.
 * @param mode the content mode
 * @returns the template bridge of a template mode, otherwise the website bridge
 */
export function viewBridgeFor(mode: ScreenModeSetting): ViewBridge {
  const source = cardSource(mode);
  return source === null ? websiteCapture : cardBridge(source);
}

/**
 * Tell the main process the size the card pages are rendered at: the frame size of the display.
 * @param width the frame width in pixels
 * @param height the frame height in pixels
 * @param round whether the display is round
 */
export function announceLayoutSize(width: number, height: number, round: boolean): void {
  viewLayout.setLayoutSize(width, height, round);
}

/**
 * Ask the main process to fit the window to the preview: this content width, and the height of the page.
 * @param contentWidth the content width of the window that shows the preview without cutting it off
 */
export function announceWindowFit(contentWidth: number): void {
  viewLayout.fitWindow(contentWidth);
}
