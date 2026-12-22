/**
 * Typed, checked DOM lookups. Replaces `document.getElementById(id) as T`,
 * which silently yields null (or a wrong element type) when the markup and the
 * code drift apart — the failure then surfaces far away as "cannot read
 * properties of null". mustGet fails at startup with the offending id instead.
 */

/** Anything with getElementById (the document, or a fake in tests). */
export interface ElementLookup {
  getElementById(id: string): unknown;
}

/**
 * Look up an element by id and check its type.
 * @param id the element id
 * @param type the expected element class (e.g. HTMLButtonElement)
 * @param root where to look (defaults to the document)
 * @returns the element, typed as `type`
 * @throws Error when the element is missing or has a different type
 */
export function mustGet<T>(
  id: string,
  type: abstract new (...args: never[]) => T,
  root: ElementLookup = document,
): T {
  const element = root.getElementById(id);
  if (element === null || element === undefined) throw new Error(`DOM element #${id} is missing.`);
  if (!(element instanceof type)) throw new Error(`DOM element #${id} is not of type ${type.name}.`);
  return element;
}
