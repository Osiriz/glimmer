/** Hands a text to the browser as a file: it asks where to save it, or puts it into the downloads. */

import { el } from "./dom";

/** The address of the file stays this long: saving has to start before it ends. */
const ADDRESS_MS = 60_000;

/**
 * Save a text as a file.
 * @param name the name of the file
 * @param text the content
 * @param type its media type
 */
export function saveTextFile(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  el("a", { attrs: { href: url, download: name } }).click();
  setTimeout(() => URL.revokeObjectURL(url), ADDRESS_MS);
}
