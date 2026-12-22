/**
 * The offscreen windows the cards and the website render in (D53, D54): never shown, no frame, no taskbar entry,
 * not focusable, exactly as large as the display in the current orientation (`viewLayout.ts`), at a device scale
 * factor of 1. A capture of their page is therefore the display's own pixels.
 */

import { BrowserWindow } from "electron";
import type { WebPreferences } from "electron";
import type { CaptureSource } from "./frameCapture";
import { getLayoutSize } from "./viewLayout";

/**
 * Create an offscreen window at the size of the display.
 * @param webPreferences the page's preferences (partition, sandbox, ...); offscreen rendering is added
 * @returns the window (not loaded yet)
 */
export function createOffscreenWindow(webPreferences: WebPreferences): BrowserWindow {
  const { width, height } = getLayoutSize();
  const window = new BrowserWindow({
    show: false,
    frame: false,
    skipTaskbar: true,
    focusable: false,
    useContentSize: true,
    width,
    height,
    backgroundColor: "#000000",
    // Rendered without a window on screen, at a device scale factor of 1: one CSS pixel is one display pixel.
    webPreferences: { ...webPreferences, offscreen: true },
  });
  // Windows cuts a new window down to the screen; a size set afterwards is kept (the 7" is 1024 pixels high).
  window.setContentSize(width, height);
  return window;
}

/**
 * What the frame capturer takes from a window: its page and its content size.
 * @param window the window
 * @returns the capture source
 */
export function captureSourceOf(window: BrowserWindow): CaptureSource {
  return { webContents: window.webContents, getBounds: () => window.getContentBounds() };
}
