/**
 * Keeps the content on the display while the editor of a source is open: the Content Source Switcher and the Media
 * Player priority wait (they ask `state.editorOpen`) and catch up when it is closed. A mode the user picks in the tray menu
 * does not wait: it closes the editor.
 */

import { state } from "./state";

let release: (() => void) | null = null;
let close: (() => void) | null = null;

/**
 * Say what catches up when an editor is closed.
 * @param callback called each time
 */
export function onContentReleased(callback: () => void): void {
  release = callback;
}

/**
 * Hold the content: an editor was opened.
 * @param closeIt closes the editor
 */
export function holdContent(closeIt: () => void): void {
  state.editorOpen = true;
  close = closeIt;
}

/** Let the content go on: the editor was closed. */
export function releaseContent(): void {
  state.editorOpen = false;
  close = null;
  release?.();
}

/** Close the open editor, if there is one. */
export function closeEditor(): void {
  close?.();
}
