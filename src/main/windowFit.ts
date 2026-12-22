/**
 * Fits the main window to its content. The height is fitted once when the renderer has applied the settings, and
 * again whenever the preview changes size. The content of the preview column is the same for every source, but the
 * form of the chosen source can be taller (and the page layout changes with every release), so a fixed number is
 * only a good first guess: the window would open with a scroll bar. The page is measured instead, in the page
 * itself.
 *
 * The width follows the display (D52): a preview that is wider than the default window lets the window grow, as far
 * as the screen allows, and a smaller preview gives the width back.
 */

import { ipcMain, screen } from "electron";
import type { BrowserWindow } from "electron";
import type { IsMainRenderer } from "../core/ipcAuth";
import { tryParseIpcArgs } from "../shared/ipc";

/** The smallest content height the main window may have (also its `minHeight`). */
export const MAIN_WINDOW_MIN_HEIGHT = 640;

/** Runs in the page: where its content ends, which is the bottom of `<main>` (its padding included). */
export const MEASURE_CONTENT_SCRIPT =
  'Math.ceil(document.querySelector("main")?.getBoundingClientRect().bottom + window.scrollY)';

/**
 * The content height the window gets.
 * @param measured the height of the page content in pixels
 * @param minContent the smallest content height of the window
 * @param maxContent the content height that still fits on the screen below the window's top edge
 * @returns the measured height, within the two limits (the smallest wins when the screen is too small)
 */
export function fitContentHeight(measured: number, minContent: number, maxContent: number): number {
  return Math.max(minContent, Math.min(Math.ceil(measured), maxContent));
}

/**
 * Whether the size of the window can be set: it exists and is neither maximized, full-screen nor minimized.
 * @param window the main window (null when there is none)
 * @returns true for a window whose size may be changed
 */
function canResize(window: BrowserWindow | null): window is BrowserWindow {
  return (
    !!window &&
    !window.isDestroyed() &&
    !window.isMaximized() &&
    !window.isFullScreen() &&
    !window.isMinimized()
  );
}

/**
 * Give the window the height of its content, within the screen's work area. Does nothing for a missing,
 * maximized, full-screen or minimized window, or when the page cannot be measured.
 * @param window the main window (null when there is none)
 * @param log where a failed measurement is reported
 */
export async function fitWindowToContent(
  window: BrowserWindow | null,
  log: { warn(message: string): void },
): Promise<void> {
  if (!canResize(window)) return;
  let measured: unknown;
  try {
    measured = await window.webContents.executeJavaScript(MEASURE_CONTENT_SCRIPT);
  } catch (error) {
    log.warn(`The window height could not be fitted to the content: ${String(error)}`);
    return;
  }
  if (typeof measured !== "number" || !Number.isFinite(measured) || window.isDestroyed()) return;

  const outer = window.getBounds();
  const content = window.getContentBounds();
  const frame = outer.height - content.height;
  const workArea = screen.getDisplayMatching(outer).workArea;
  const target = fitContentHeight(
    measured,
    MAIN_WINDOW_MIN_HEIGHT,
    workArea.y + workArea.height - outer.y - frame,
  );
  if (target !== content.height) window.setContentSize(content.width, target);
}

/**
 * What the width fit remembers while the window is wider than it was: the width before it grew and the width it
 * grew to. null while the window has the width it was given.
 */
export type WidthFitState = { readonly base: number; readonly grown: number } | null;

/**
 * How many pixels the content width may differ from the width the window grew to and still count as unchanged: at a
 * scaling such as 125 % the width the window reports can be a pixel off the one it was given.
 */
const WIDTH_ROUNDING_PX = 2;

/**
 * The content width the window gets for a preview. The window is never narrower than it was before it grew, and it
 * grows to the needed width as far as the screen allows. When the window still has the width it grew to (give or take
 * the rounding of a scaled screen), the width from before is remembered, so a smaller preview gives the width back; a window the user resized meanwhile keeps
 * its width as the new starting point.
 * @param current the content width of the window now
 * @param required the content width the preview needs
 * @param maxContent the widest content that fits the screen
 * @param previous what the last fit remembered
 * @returns the width to give the window and what to remember
 */
export function fitContentWidth(
  current: number,
  required: number,
  maxContent: number,
  previous: WidthFitState,
): { readonly width: number; readonly state: WidthFitState } {
  const base =
    previous !== null && Math.abs(previous.grown - current) <= WIDTH_ROUNDING_PX ? previous.base : current;
  const width = Math.max(base, Math.min(Math.ceil(required), maxContent));
  return { width, state: width === base ? null : { base, grown: width } };
}

/**
 * Give the window the content width a preview needs, and keep the window on its screen. Does nothing for a
 * missing, maximized, full-screen or minimized window.
 * @param window the main window (null when there is none)
 * @param required the content width the preview needs
 * @param previous what the last width fit remembered
 * @returns what to remember for the next fit
 */
export function fitWindowWidth(
  window: BrowserWindow | null,
  required: number,
  previous: WidthFitState,
): WidthFitState {
  if (!canResize(window)) return previous;
  const outer = window.getBounds();
  const content = window.getContentBounds();
  const workArea = screen.getDisplayMatching(outer).workArea;
  const fit = fitContentWidth(
    content.width,
    required,
    workArea.width - (outer.width - content.width),
    previous,
  );
  if (fit.width !== content.width) {
    window.setContentSize(fit.width, content.height);
    const grown = window.getBounds();
    const x = Math.max(workArea.x, Math.min(grown.x, workArea.x + workArea.width - grown.width));
    if (x !== grown.x) window.setPosition(x, grown.y);
  }
  return fit.state;
}

/** What the window fit needs from the app. */
export interface WindowFitOptions {
  readonly isMainRenderer: IsMainRenderer;
  readonly getWindow: () => BrowserWindow | null;
  readonly log: { warn(message: string): void };
}

/**
 * Fit the window to its content when the renderer reports that the settings are applied (its start-up
 * message "app:settings-ready"), and again with every size the preview announces after that ("view:fitWindow",
 * the content width it needs). A message from anything but the main renderer is ignored and does not use up the
 * one shot; the settings message itself carries nothing this reads. A size announced earlier waits for the
 * first fit: the page is not complete before, so its height would be measured too early.
 * @param options the sender check, the window accessor and the logger
 */
export function registerWindowFit(options: WindowFitOptions): void {
  let settingsReady = false;
  let requiredWidth = 0;
  let widthState: WidthFitState = null;

  function fit(): void {
    const window = options.getWindow();
    widthState = fitWindowWidth(window, requiredWidth, widthState);
    void fitWindowToContent(window, options.log);
  }

  function onSettingsReady(event: Parameters<IsMainRenderer>[0], ...args: unknown[]): void {
    if (!options.isMainRenderer(event) || !tryParseIpcArgs("app:settings-ready", args)) return;
    ipcMain.removeListener("app:settings-ready", onSettingsReady);
    settingsReady = true;
    fit();
  }
  ipcMain.on("app:settings-ready", onSettingsReady);

  ipcMain.on("view:fitWindow", (event, ...args: unknown[]) => {
    if (!options.isMainRenderer(event)) return;
    const parsed = tryParseIpcArgs("view:fitWindow", args);
    if (!parsed) return;
    requiredWidth = parsed[0];
    if (settingsReady) fit();
  });
}
