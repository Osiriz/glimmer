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

/** Whether that display is round: the cards then show their round view. */
let layoutRound = false;
const roundListeners: Array<(round: boolean) => void> = [];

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
 * Remember whether the display is round and tell the listeners when that changed (another display of the same size
 * can have another shape).
 * @param round whether the display is round
 */
export function setLayoutRound(round: boolean): void {
  if (round === layoutRound) return;
  layoutRound = round;
  for (const listener of roundListeners) listener(round);
}

/**
 * Whether the display is round.
 * @returns as last announced by the renderer
 */
export function getLayoutRound(): boolean {
  return layoutRound;
}

/**
 * Be told whenever the shape of the display changes.
 * @param listener called with whether it is round now
 */
export function onLayoutRoundChange(listener: (round: boolean) => void): void {
  roundListeners.push(listener);
}

/**
 * Take the display size from the main renderer.
 * @param isMainRenderer the sender check of the main window
 */
export function registerViewLayoutIpc(isMainRenderer: IsMainRenderer): void {
  ipcMain.on("view:setLayoutSize", (event, ...args: unknown[]) => {
    if (!isMainRenderer(event)) return;
    const parsed = tryParseIpcArgs("view:setLayoutSize", args);
    if (!parsed) return;
    setLayoutRound(parsed[2]);
    setLayoutSize({ width: parsed[0], height: parsed[1] });
  });
}
