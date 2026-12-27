/** Access to the page shell (`index.html`). New nodes are built with `src/sourcekit/form/dom.ts`. */

/**
 * An element of the page shell (`index.html`) by its id.
 * @param id the id
 * @returns the element
 * @throws Error when the shell has no such element (a mistake of the code, not of the user)
 */
export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (node === null) throw new Error(`The page has no element "${id}".`);
  return node as T;
}
