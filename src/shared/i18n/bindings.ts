/**
 * The attributes of the HTML pages that name a text of the catalogue (`data-i18n*`), read without a DOM.
 *
 * - `data-i18n="key"`: the text of the element
 * - `data-i18n-rich="key"`: the text with `**bold**` and `` `code` `` (see rich.ts)
 * - `data-i18n-attrs="aria-label=key;title=key"`: attributes of the element
 */

/** One attribute of an element and the key of its text. */
export interface AttributeBinding {
  readonly attribute: string;
  readonly key: string;
}

/** The attributes a page may fill with a text. */
export const TRANSLATABLE_ATTRIBUTES: readonly string[] = ["aria-label", "title", "placeholder", "label"];

/**
 * Read the value of a `data-i18n-attrs` attribute.
 * @param spec for example `aria-label=report.label;title=report.title`
 * @returns the bindings; entries that are malformed or name an attribute that may not be filled are left out
 */
export function parseAttributeBindings(spec: string): AttributeBinding[] {
  const bindings: AttributeBinding[] = [];
  for (const entry of spec.split(";")) {
    const separator = entry.indexOf("=");
    if (separator < 1) continue;
    const attribute = entry.slice(0, separator).trim();
    const key = entry.slice(separator + 1).trim();
    if (key !== "" && TRANSLATABLE_ATTRIBUTES.includes(attribute)) bindings.push({ attribute, key });
  }
  return bindings;
}
