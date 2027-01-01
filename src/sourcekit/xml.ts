/**
 * A small XML reader for content sources (feeds, answers of an API).
 *
 * The app has no runtime dependency besides zod and the main process has no DOMParser, so this
 * is a strict-enough reader of its own. It is built for hostile input (the document is
 * third-party data):
 *  - no entity is ever expanded beyond the five predefined ones and numeric character references,
 *    so a DOCTYPE with entity definitions cannot blow up (it is skipped, never interpreted);
 *  - depth, element count and tag length are bounded; the caller bounds the body size;
 *  - every scan is linear (no nested quantifiers on unbounded text).
 *
 * Free of Electron/DOM/network access: unit-tested in Node.
 */

/**
 * Why a text is not usable as XML.
 * - `no-element`: there is no element in it
 * - `malformed`: broken markup
 * - `too-complex`: nested or large beyond the limits
 */
export type XmlErrorKind = "no-element" | "malformed" | "too-complex";

/** A text that cannot be read as XML; never contains a part of the text. */
export class XmlError extends Error {
  readonly kind: XmlErrorKind;

  /**
   * @param kind the failure category
   */
  constructor(kind: XmlErrorKind) {
    super(`XML could not be read (${kind})`);
    this.name = "XmlError";
    this.kind = kind;
  }
}

/** Deepest accepted element nesting (real documents stay below ten). */
const MAX_DEPTH = 32;
/** Most elements in one document (a feed of 500 entries has a few thousand). */
const MAX_ELEMENTS = 50_000;
/** Longest start tag; far above any real one, and it bounds the work done per tag. */
const MAX_TAG_LENGTH = 4096;
/** An element of the document. */
export interface XmlElement {
  /** The qualified name ("content:encoded"). */
  readonly name: string;
  readonly attributes: Readonly<Record<string, string>>;
  /** The child elements. */
  readonly children: XmlElement[];
  /** The text pieces and the child elements in document order (comments left out). */
  readonly content: (string | XmlElement)[];
}

/** The named entities XML defines. */
export const XML_ENTITIES: Readonly<Record<string, string>> = {
  lt: "<",
  gt: ">",
  amp: "&",
  quot: '"',
  apos: "'",
};

const ENTITY_PATTERN = /&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,10});/gi;

/**
 * A character reference as text.
 * @param code the code point
 * @returns the character, "" for a code point that is no text (NUL, controls, surrogates, out of range)
 */
function codePointText(code: number): string {
  const isControl = code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d;
  const isSurrogate = code >= 0xd800 && code <= 0xdfff;
  return isControl || isSurrogate || code > 0x10ffff ? "" : String.fromCodePoint(code);
}

/**
 * Replace the entities of a text.
 * @param text the text
 * @param named the named entities that are known (an unknown one is left as written)
 * @returns the text with the numeric references and the known names resolved (once, not recursively)
 */
export function decodeEntities(text: string, named: Readonly<Record<string, string>>): string {
  if (!text.includes("&")) return text;
  return text.replace(ENTITY_PATTERN, (whole, body: string) => {
    if (body.startsWith("#x") || body.startsWith("#X"))
      return codePointText(Number.parseInt(body.slice(2), 16));
    if (body.startsWith("#")) return codePointText(Number.parseInt(body.slice(1), 10));
    const value = Object.hasOwn(named, body) ? named[body] : undefined;
    return value ?? whole;
  });
}

/**
 * A name as it is kept.
 * @param name the name as written
 * @param ignoreCase true for lower case
 * @returns the name
 */
function foldName(name: string, ignoreCase: boolean): string {
  return ignoreCase ? name.toLowerCase() : name;
}

/**
 * The start tag at a position: its name, attributes and where it ends.
 * @param source the document
 * @param start the index of the "<"
 * @param ignoreCase true to read the names in lower case
 * @returns the tag, or null when it is not closed within the length limit
 */
function readStartTag(
  source: string,
  start: number,
  ignoreCase: boolean,
): { element: XmlElement; selfClosing: boolean; end: number } | null {
  let quote = "";
  const limit = Math.min(source.length, start + MAX_TAG_LENGTH);
  let end = -1;
  for (let i = start + 1; i < limit; i += 1) {
    const char = source[i];
    if (quote !== "") {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === ">") {
      end = i;
      break;
    }
  }
  if (end === -1) return null;
  const inner = source.slice(start + 1, end);
  const selfClosing = inner.endsWith("/");
  const body = selfClosing ? inner.slice(0, -1) : inner;
  const nameEnd = body.search(/[\s]/);
  const name = foldName(nameEnd === -1 ? body : body.slice(0, nameEnd), ignoreCase);
  if (name === "") return null;
  // Without a prototype: a name such as "__proto__" is a name like any other.
  const attributes = Object.create(null) as Record<string, string>;
  if (nameEnd !== -1) {
    // The look-behind keeps the scan linear: a name is tried from its first character only.
    const pattern = /(?<![^\s=/"'])([^\s=/"']+)\s*=\s*("[^"]*"|'[^']*')/g;
    for (const [, key, quoted] of body.slice(nameEnd).matchAll(pattern)) {
      // Both groups always take part in a match; String() only satisfies the index-signature types.
      attributes[foldName(String(key), ignoreCase)] = decodeEntities(
        String(quoted).slice(1, -1),
        XML_ENTITIES,
      );
    }
  }
  return { element: { name, attributes, children: [], content: [] }, selfClosing, end };
}

/**
 * The index after a markup declaration (`<!DOCTYPE ...>`), whose internal subset may hold `>`.
 * Nothing in it is interpreted.
 * @param source the document
 * @param start the index of the "<!"
 * @returns the index after the declaration, or -1 when it is not closed
 */
function skipDeclaration(source: string, start: number): number {
  const close = source.indexOf(">", start);
  if (close === -1) return -1;
  // Only up to the ">": looking further for a "[" would read the rest of the document for every declaration.
  const subset = source.slice(start, close).indexOf("[");
  if (subset === -1) return close + 1;
  const subsetEnd = source.indexOf("]", start + subset);
  const after = subsetEnd === -1 ? -1 : source.indexOf(">", subsetEnd);
  return after === -1 ? -1 : after + 1;
}

/**
 * Read an XML document into a tree.
 * @param source the document text
 * @param ignoreCase true to read all names in lower case and to let a closing tag differ in case (feeds are written by hand)
 * @returns the root element
 * @throws XmlError "no-element" when there is no element, "malformed" for broken markup, "too-complex" beyond the limits
 */
export function parseXml(source: string, ignoreCase = false): XmlElement {
  const stack: XmlElement[] = [];
  let root: XmlElement | null = null;
  let elements = 0;
  let pos = 0;
  const addText = (text: string): void => {
    const top = stack.at(-1);
    if (!top) return;
    const last = top.content.at(-1);
    if (typeof last === "string") top.content[top.content.length - 1] = last + text;
    else top.content.push(text);
  };
  while (pos < source.length) {
    const lt = source.indexOf("<", pos);
    // Text after the last tag belongs to no element: it follows the root, or the document is not closed.
    if (lt === -1) break;
    if (lt > pos) addText(decodeEntities(source.slice(pos, lt), XML_ENTITIES));
    if (source.startsWith("<!--", lt)) {
      const end = source.indexOf("-->", lt + 4);
      if (end === -1) throw new XmlError("malformed");
      pos = end + 3;
    } else if (source.startsWith("<![CDATA[", lt)) {
      const end = source.indexOf("]]>", lt + 9);
      if (end === -1) throw new XmlError("malformed");
      addText(source.slice(lt + 9, end));
      pos = end + 3;
    } else if (source.startsWith("<?", lt)) {
      const end = source.indexOf("?>", lt + 2);
      if (end === -1) throw new XmlError("malformed");
      pos = end + 2;
    } else if (source.startsWith("<!", lt)) {
      const after = skipDeclaration(source, lt);
      if (after === -1) throw new XmlError("malformed");
      pos = after;
    } else if (source.startsWith("</", lt)) {
      const end = source.indexOf(">", lt);
      if (end === -1 || end - lt > MAX_TAG_LENGTH) throw new XmlError("malformed");
      const top = stack.pop();
      if (!top || top.name !== foldName(source.slice(lt + 2, end).trim(), ignoreCase)) {
        throw new XmlError("malformed");
      }
      pos = end + 1;
      if (stack.length === 0) break;
    } else {
      const tag = readStartTag(source, lt, ignoreCase);
      if (!tag) throw new XmlError("malformed");
      elements += 1;
      if (elements > MAX_ELEMENTS || stack.length >= MAX_DEPTH) throw new XmlError("too-complex");
      const parent = stack.at(-1);
      // The first element is the root; the loop ends when it closes, so there is never a second one.
      if (parent) {
        parent.children.push(tag.element);
        parent.content.push(tag.element);
      } else root = tag.element;
      if (!tag.selfClosing) stack.push(tag.element);
      pos = tag.end + 1;
      if (tag.selfClosing && stack.length === 0) break;
    }
  }
  if (root === null) throw new XmlError("no-element");
  if (stack.length > 0) throw new XmlError("malformed");
  return root;
}

/**
 * The encoding a byte order mark announces.
 * @param bytes the response body
 * @returns the encoding, or null without a byte order mark
 */
function bomEncoding(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return "utf-8";
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return "utf-16le";
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return "utf-16be";
  return null;
}

/**
 * The charset parameter of a Content-Type header.
 * @param contentType the header value, if there is one
 * @returns the charset label, or null without one
 */
function headerCharset(contentType: string | null | undefined): string | null {
  return /;\s*charset\s*=\s*"?([A-Za-z0-9._:-]{1,40})"?/i.exec(contentType ?? "")?.[1] ?? null;
}

/**
 * The encoding of the XML declaration. A declaration that could be read byte by byte is no
 * UTF-16 document, whatever it says: a "UTF-16" label there is read as UTF-8.
 * @param bytes the response body
 * @returns the encoding label, or null without a declaration
 */
function declaredEncoding(bytes: Uint8Array): string | null {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 200));
  const label = /<\?xml[^>]*?\bencoding\s*=\s*["']([A-Za-z0-9._:-]{1,40})["']/.exec(head)?.[1] ?? null;
  return label !== null && /^utf-?16/i.test(label) ? "utf-8" : label;
}

/**
 * Decode the bytes of a document. The encoding comes, in this order, from a byte order mark, the
 * charset of the Content-Type header, the XML declaration (German feeds are often ISO-8859-1),
 * and is UTF-8 otherwise. A label the runtime does not know is skipped.
 * @param bytes the response body
 * @param contentType the Content-Type header of the response, if known
 * @returns the text
 */
export function decodeXmlBytes(bytes: Uint8Array, contentType?: string | null): string {
  for (const label of [bomEncoding(bytes), headerCharset(contentType), declaredEncoding(bytes)]) {
    if (label === null) continue;
    try {
      return new TextDecoder(label).decode(bytes);
    } catch {
      // An encoding the runtime does not know: try the next source.
    }
  }
  return new TextDecoder("utf-8").decode(bytes);
}
