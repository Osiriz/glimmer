/**
 * Reader for web feeds: RSS 2.0, RSS 1.0 (RDF) and Atom.
 *
 * The app has no runtime dependency besides zod and the main process has no DOMParser, so this
 * is a small, strict-enough XML reader of its own. It is built for hostile input (a feed is
 * third-party data):
 *  - no entity is ever expanded beyond the five predefined ones and numeric character references,
 *    so a DOCTYPE with entity definitions cannot blow up (it is skipped, never interpreted);
 *  - depth, element count and tag length are bounded; the caller bounds the body size;
 *  - every scan is linear (no nested quantifiers on unbounded text).
 *
 * The result holds plain text only: titles and short texts are stripped of markup and entities
 * here, so the template can write them with textContent without any further care.
 *
 * Free of Electron/DOM/network access: unit-tested in Node, used by the main process.
 */

/** One entry of a feed, reduced to what the card shows. */
export interface FeedEntry {
  /** A stable identity within the feed (guid, id or link), used to drop duplicates. */
  readonly id: string;
  readonly title: string;
  /** The short text: the summary or the beginning of the content, without markup. */
  readonly text: string;
  /** Publication time in milliseconds since the epoch, null when the feed gives none we can read. */
  readonly published: number | null;
}

/** A parsed feed. */
export interface ParsedFeed {
  /** The feed's own title ("" when it has none). */
  readonly title: string;
  readonly entries: readonly FeedEntry[];
}

/**
 * Why a body is not usable as a feed.
 * - `not-feed`: not XML, or XML whose root is no feed (an HTML page, a sitemap, ...)
 * - `malformed`: broken XML
 * - `too-complex`: nested or large beyond the limits
 */
export type FeedParseKind = "not-feed" | "malformed" | "too-complex";

/** A body that cannot be read as a feed; never contains a part of the body. */
export class FeedParseError extends Error {
  readonly kind: FeedParseKind;

  /**
   * @param kind the failure category
   */
  constructor(kind: FeedParseKind) {
    super(`Feed could not be read (${kind})`);
    this.name = "FeedParseError";
    this.kind = kind;
  }
}

/** Deepest accepted element nesting (real feeds stay below ten). */
const MAX_DEPTH = 32;
/** Most elements in one document (a feed of 500 entries has a few thousand). */
const MAX_ELEMENTS = 50_000;
/** Longest start tag; far above any real one, and it bounds the work done per tag. */
const MAX_TAG_LENGTH = 4096;
/** The most characters of one text field that are looked at before markup is stripped. */
const MAX_RAW_TEXT = 20_000;
/** Longest title kept. */
export const FEED_TITLE_MAX_LENGTH = 300;
/** Longest short text kept (the card shows at most three lines of it). */
export const FEED_TEXT_MAX_LENGTH = 400;
/** The most entries read from one feed. */
export const FEED_MAX_ENTRIES = 50;
/** Oldest and newest publication time accepted (anything else is a broken date). */
const MIN_DATE = Date.UTC(1990, 0, 1);
const MAX_DATE = Date.UTC(2100, 0, 1);

/** An element of the document. */
interface XmlElement {
  /** The qualified name in lower case ("content:encoded"). */
  readonly name: string;
  readonly attributes: Readonly<Record<string, string>>;
  /** The child elements. */
  readonly children: XmlElement[];
  /** The text pieces and the child elements in document order (comments left out). */
  readonly content: (string | XmlElement)[];
}

/** The named entities XML defines. */
const XML_ENTITIES: Readonly<Record<string, string>> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

/** The named entities of HTML that show up in feed texts (the rest stays as written). */
const HTML_ENTITIES: Readonly<Record<string, string>> = {
  ...XML_ENTITIES,
  nbsp: " ",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  lsquo: "‘",
  rsquo: "’",
  sbquo: "‚",
  ldquo: "“",
  rdquo: "”",
  bdquo: "„",
  laquo: "«",
  raquo: "»",
  bull: "•",
  middot: "·",
  copy: "©",
  reg: "®",
  trade: "™",
  euro: "€",
  auml: "ä",
  ouml: "ö",
  uuml: "ü",
  Auml: "Ä",
  Ouml: "Ö",
  Uuml: "Ü",
  szlig: "ß",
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
  return code === 0 || isControl || isSurrogate || code > 0x10ffff ? "" : String.fromCodePoint(code);
}

/**
 * Replace the entities of a text.
 * @param text the text
 * @param named the named entities that are known (an unknown one is left as written)
 * @returns the text with the numeric references and the known names resolved (once, not recursively)
 */
function decodeEntities(text: string, named: Readonly<Record<string, string>>): string {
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
 * The start tag at a position: its name, attributes and where it ends.
 * @param source the document
 * @param start the index of the "<"
 * @returns the tag, or null when it is not closed within the length limit
 */
function readStartTag(
  source: string,
  start: number,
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
  const name = (nameEnd === -1 ? body : body.slice(0, nameEnd)).toLowerCase();
  if (name === "") return null;
  const attributes: Record<string, string> = {};
  if (nameEnd !== -1) {
    // The look-behind keeps the scan linear: a name is tried from its first character only.
    const pattern = /(?<![^\s=/"'])([^\s=/"']+)\s*=\s*("[^"]*"|'[^']*')/g;
    for (const [, key, quoted] of body.slice(nameEnd).matchAll(pattern)) {
      // Both groups always take part in a match; String() only satisfies the index-signature types.
      attributes[String(key).toLowerCase()] = decodeEntities(String(quoted).slice(1, -1), XML_ENTITIES);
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
 * @returns the root element
 * @throws FeedParseError "not-feed" when there is no element, "malformed" for broken markup, "too-complex" beyond the limits
 */
function parseXml(source: string): XmlElement {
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
    if (lt === -1) {
      addText(decodeEntities(source.slice(pos), XML_ENTITIES));
      break;
    }
    if (lt > pos) addText(decodeEntities(source.slice(pos, lt), XML_ENTITIES));
    if (source.startsWith("<!--", lt)) {
      const end = source.indexOf("-->", lt + 4);
      if (end === -1) throw new FeedParseError("malformed");
      pos = end + 3;
    } else if (source.startsWith("<![CDATA[", lt)) {
      const end = source.indexOf("]]>", lt + 9);
      if (end === -1) throw new FeedParseError("malformed");
      addText(source.slice(lt + 9, end));
      pos = end + 3;
    } else if (source.startsWith("<?", lt)) {
      const end = source.indexOf("?>", lt + 2);
      if (end === -1) throw new FeedParseError("malformed");
      pos = end + 2;
    } else if (source.startsWith("<!", lt)) {
      const after = skipDeclaration(source, lt);
      if (after === -1) throw new FeedParseError("malformed");
      pos = after;
    } else if (source.startsWith("</", lt)) {
      const end = source.indexOf(">", lt);
      if (end === -1 || end - lt > MAX_TAG_LENGTH) throw new FeedParseError("malformed");
      const top = stack.pop();
      if (
        !top ||
        top.name !==
          source
            .slice(lt + 2, end)
            .trim()
            .toLowerCase()
      ) {
        throw new FeedParseError("malformed");
      }
      pos = end + 1;
      if (stack.length === 0) break;
    } else {
      const tag = readStartTag(source, lt);
      if (!tag) throw new FeedParseError("malformed");
      elements += 1;
      if (elements > MAX_ELEMENTS || stack.length >= MAX_DEPTH) throw new FeedParseError("too-complex");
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
  if (root === null) throw new FeedParseError("not-feed");
  if (stack.length > 0) throw new FeedParseError("malformed");
  return root;
}

/**
 * The part of a qualified name after the prefix.
 * @param name the qualified name ("content:encoded")
 * @returns the local name ("encoded")
 */
function localName(name: string): string {
  return name.slice(name.indexOf(":") + 1);
}

/**
 * The first child element with one of the given names.
 * @param parent the element
 * @param names qualified lower-case names, in order of preference
 * @returns the child, or null
 */
function childOf(parent: XmlElement, names: readonly string[]): XmlElement | null {
  for (const name of names) {
    const found = parent.children.find((child) => child.name === name);
    if (found) return found;
  }
  return null;
}

/**
 * All the text inside an element, children included (an XHTML summary has its words in children).
 * @param element the element
 * @returns the text
 */
function deepText(element: XmlElement): string {
  return element.content.map((part) => (typeof part === "string" ? part : ` ${deepText(part)} `)).join("");
}

/**
 * Remove the `<script>` and `<style>` blocks of a text (their content is no text). Linear: an
 * unclosed block swallows the rest instead of being searched for again.
 * @param text the HTML text
 * @returns the text without those blocks
 */
function dropBlocks(text: string): string {
  const lower = text.toLowerCase();
  let result = "";
  let pos = 0;
  while (pos < text.length) {
    let start = -1;
    let tag = "";
    for (const name of ["script", "style"]) {
      const found = lower.indexOf(`<${name}`, pos);
      if (found !== -1 && (start === -1 || found < start)) {
        start = found;
        tag = name;
      }
    }
    if (start === -1) break;
    result += `${text.slice(pos, start)} `;
    const close = lower.indexOf(`</${tag}`, start);
    const end = close === -1 ? -1 : lower.indexOf(">", close);
    pos = end === -1 ? text.length : end + 1;
  }
  return result + text.slice(pos);
}

/**
 * A feed text as plain text: markup removed, entities resolved, white space collapsed.
 * @param raw the text as the feed holds it (it may be escaped or CDATA-wrapped HTML)
 * @param maxLength the longest result
 * @returns the plain text, cut at maxLength
 */
export function plainText(raw: string, maxLength: number): string {
  // A tag cannot contain "<": a stray one ends the search for its ">" (keeps the scan linear).
  const withoutTags = dropBlocks(raw.slice(0, MAX_RAW_TEXT)).replace(/<\/?[a-z!][^<>]*>/gi, " ");
  const text = decodeEntities(withoutTags, HTML_ENTITIES).replace(/\s+/g, " ").trim();
  if (text.length <= maxLength) return text;
  // A cut must not leave half a surrogate pair (an emoji) at the end.
  const cut = text.slice(0, maxLength);
  return (/[\ud800-\udbff]$/.test(cut) ? cut.slice(0, -1) : cut).trimEnd();
}

/**
 * A publication time.
 * @param text the date as the feed writes it (RFC 822 or ISO 8601)
 * @returns milliseconds since the epoch, null when it is missing, unreadable or implausible
 */
function readDate(text: string | null): number | null {
  if (text === null) return null;
  const time = Date.parse(text.trim());
  return Number.isFinite(time) && time >= MIN_DATE && time < MAX_DATE ? time : null;
}

/**
 * The text of the first of the named children.
 * @param parent the element
 * @param names the candidate names
 * @returns the text, null when none of them exists
 */
function textOf(parent: XmlElement, names: readonly string[]): string | null {
  const child = childOf(parent, names);
  return child ? deepText(child) : null;
}

/**
 * One entry (an RSS/RDF `item` or an Atom `entry`).
 * @param element the element
 * @param atom whether it is an Atom entry
 * @returns the entry, null when it has neither a title nor a text
 */
function readEntry(element: XmlElement, atom: boolean): FeedEntry | null {
  const title = plainText(textOf(element, ["title"]) ?? "", FEED_TITLE_MAX_LENGTH);
  // The short text: the summary first, the full content when there is no summary.
  const text = plainText(
    (atom ? textOf(element, ["summary", "content"]) : textOf(element, ["description", "content:encoded"])) ??
      "",
    FEED_TEXT_MAX_LENGTH,
  );
  if (title === "" && text === "") return null;
  const date = atom
    ? textOf(element, ["published", "updated"])
    : textOf(element, ["pubdate", "dc:date", "published", "updated"]);
  const link = atom ? childOf(element, ["link"])?.attributes["href"] : textOf(element, ["link"]);
  const id = (textOf(element, atom ? ["id"] : ["guid"]) ?? link ?? "").trim() || `${title}\n${text}`;
  return {
    id: id.slice(0, 2048),
    // An entry without a title shows its text as the title; a text that repeats the title is dropped.
    title: title === "" ? text : title,
    text: title === "" || text === title ? "" : text,
    published: readDate(date),
  };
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
 * Decode the bytes of a feed. The encoding comes, in this order, from a byte order mark, the
 * charset of the Content-Type header, the XML declaration (German feeds are often ISO-8859-1),
 * and is UTF-8 otherwise. A label the runtime does not know is skipped.
 * @param bytes the response body
 * @param contentType the Content-Type header of the response, if known
 * @returns the text
 */
export function decodeFeedBytes(bytes: Uint8Array, contentType?: string | null): string {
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

/**
 * Read a feed.
 * @param source the document text
 * @returns the title and the entries (at most FEED_MAX_ENTRIES, in the order of the feed)
 * @throws FeedParseError when the text is no RSS, RDF or Atom document
 */
export function parseFeed(source: string): ParsedFeed {
  const root = parseXml(source);
  const kind = localName(root.name);
  if (kind !== "rss" && kind !== "feed" && kind !== "rdf") throw new FeedParseError("not-feed");
  const atom = kind === "feed";
  const channel = atom ? root : childOf(root, ["channel"]);
  if (!channel) throw new FeedParseError("not-feed");
  // RSS 2.0 keeps its items in the channel, RSS 1.0 next to it.
  const holder = kind === "rdf" ? root : channel;
  const entries: FeedEntry[] = [];
  for (const child of holder.children) {
    if (child.name !== (atom ? "entry" : "item")) continue;
    const entry = readEntry(child, atom);
    if (entry) entries.push(entry);
    if (entries.length >= FEED_MAX_ENTRIES) break;
  }
  return { title: plainText(textOf(channel, ["title"]) ?? "", FEED_TITLE_MAX_LENGTH), entries };
}
