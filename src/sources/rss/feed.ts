/**
 * Reader for web feeds: RSS 2.0, RSS 1.0 (RDF) and Atom, on top of the bounded XML reader (sourcekit/xml.ts).
 *
 * The result holds plain text only: titles and short texts are stripped of markup and entities
 * here, so the template can write them with textContent without any further care.
 *
 * Free of Electron/DOM/network access: unit-tested in Node, used by the main process.
 */

import { decodeEntities, parseXml, XML_ENTITIES } from "../../sourcekit/xml";
import type { XmlElement, XmlError } from "../../sourcekit/xml";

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
 * Read the document of a feed (names in lower case).
 * @param source the document text
 * @returns the root element
 * @throws FeedParseError when it is no usable XML
 */
function readDocument(source: string): XmlElement {
  try {
    return parseXml(source, true);
  } catch (error) {
    // The reader throws nothing else.
    const { kind } = error as XmlError;
    throw new FeedParseError(kind === "no-element" ? "not-feed" : kind);
  }
}

/**
 * Read a feed.
 * @param source the document text
 * @returns the title and the entries (at most FEED_MAX_ENTRIES, in the order of the feed)
 * @throws FeedParseError when the text is no RSS, RDF or Atom document
 */
export function parseFeed(source: string): ParsedFeed {
  const root = readDocument(source);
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
