/**
 * The size the card pages are rendered at (D53): the frame size of the display in the current orientation, as the
 * renderer last announced it. The card views render offscreen at exactly this size, so they follow it when it
 * changes (another display, a turn between portrait and landscape).
 */

import { ipcMain } from "electron";
import type { IsMainRenderer } from "../core/ipcAuth";
import { TURING_3_5_SIZE } from "../shared/display/panelDriver";
import type { DisplaySize } from "../shared/display/panelDriver";
import { tryParseIpcArgs } from "../shared/ipc";

/** Until the renderer announces the real frame size, the cards are rendered for the default display. */
let layoutSize: DisplaySize = TURING_3_5_SIZE;

/** Who is told when the size changes (the card views). */
const listeners: Array<(size: DisplaySize) => void> = [];

/**
 * Remember the size the cards are rendered at and tell the listeners when it changed. The renderer announces it
 * with every preview update, so an unchanged size must cost nothing.
 * @param size the frame size of the display in the current orientation
 */
export function setLayoutSize(size: DisplaySize): void {
  if (size.width === layoutSize.width && size.height === layoutSize.height) return;
  layoutSize = size;
  for (const listener of listeners) listener(size);
}

/**
 * The size the cards are rendered at.
 * @returns the frame size of the display in the current orientation
 */
export function getLayoutSize(): DisplaySize {
  return layoutSize;
}

/**
 * Be told whenever the size changes.
 * @param listener called with the new size
 */
export function onLayoutSizeChange(listener: (size: DisplaySize) => void): void {
  listeners.push(listener);
}

/**
 * Take the display size from the main renderer.
 * @param isMainRenderer the sender check of the main window
 */
export function registerViewLayoutIpc(isMainRenderer: IsMainRenderer): void {
  ipcMain.on("view:setLayoutSize", (event, ...args: unknown[]) => {
    if (!isMainRenderer(event)) return;
    const parsed = tryParseIpcArgs("view:setLayoutSize", args);
    if (parsed) setLayoutSize({ width: parsed[0], height: parsed[1] });
  });
}
