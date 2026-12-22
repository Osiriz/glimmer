/**
 * Small helpers to build DOM nodes. Everything goes through `textContent` and `setAttribute`: the page never writes
 * HTML from a string, so nothing a server or a source sends can become markup.
 */

/** A child of a node: a node, a text, or nothing. */
export type Child = Node | string | null;

/** What a node needs besides its children. */
export interface Props {
  readonly class?: string;
  readonly text?: string;
  readonly attrs?: Readonly<Record<string, string>>;
}

/**
 * Create an element.
 * @param tag the tag name
 * @param props class, text and attributes
 * @param children the children, in order (null is skipped)
 * @returns the element
 */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.class !== undefined) node.className = props.class;
  if (props.text !== undefined) node.textContent = props.text;
  for (const [name, value] of Object.entries(props.attrs ?? {})) node.setAttribute(name, value);
  for (const child of children) if (child !== null) node.append(child);
  return node;
}

let counter = 0;

/**
 * A fresh id for a label and its control.
 * @param prefix the start of the id
 * @returns an id that is unique on the page
 */
export function uid(prefix: string): string {
  counter += 1;
  return `${prefix}-${counter}`;
}

/**
 * A button.
 * @param text the label
 * @param onClick what a click does
 * @param extra more classes and attributes
 * @returns the button
 */
export function button(text: string, onClick: () => void, extra: Props = {}): HTMLButtonElement {
  const node = el("button", { ...extra, text, attrs: { type: "button", ...extra.attrs } });
  node.addEventListener("click", onClick);
  return node;
}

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
