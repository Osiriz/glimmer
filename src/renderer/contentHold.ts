/**
 * Keeps the content on the display while the editor of a source is open: the Content Source Switcher and the Media
 * Player priority wait (they ask `state.editorOpen`) and catch up when it is closed.
 */

import { state } from "./state";

let release: (() => void) | null = null;

/**
 * Say what catches up when an editor is closed.
 * @param callback called each time
 */
export function onContentReleased(callback: () => void): void {
  release = callback;
}

/**
 * Hold the content or let it go on.
 * @param open whether an editor is open
 */
export function holdContent(open: boolean): void {
  state.editorOpen = open;
  if (!open) release?.();
}
