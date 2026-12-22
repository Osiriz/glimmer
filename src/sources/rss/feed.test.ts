import { describe, expect, it } from "vitest";
import {
  decodeFeedBytes,
  FEED_MAX_ENTRIES,
  FEED_TEXT_MAX_LENGTH,
  FEED_TITLE_MAX_LENGTH,
  FeedParseError,
  parseFeed,
  plainText,
} from "./feed";
import type { FeedParseKind } from "./feed";

// The failure code of a document that cannot be read.
function failureOf(source: string): FeedParseKind {
  try {
    parseFeed(source);
  } catch (error) {
    if (error instanceof FeedParseError) return error.kind;
    throw error;
  }
  throw new Error("Expected the document to be refused.");
}

// An RSS 2.0 document around the given items.
function rss(items: string, channelHead = "<title>Channel</title>"): string {
  return `<?xml version="1.0"?><rss version="2.0"><channel>${channelHead}${items}</channel></rss>`;
}

describe("parseFeed: RSS 2.0", () => {
  it("reads the title, the entries and their dates", () => {
    const feed = parseFeed(
      rss(`
        <item><title>First</title><description>Hello world</description>
          <pubDate>Mon, 07 Dec 2026 12:00:00 GMT</pubDate><guid>id-1</guid></item>
        <item><title>Second</title><description>More</description>
          <pubDate>Sun, 06 Dec 2026 08:30:00 +0100</pubDate><link>https://example.org/2</link></item>`),
    );
    expect(feed.title).toBe("Channel");
    expect(feed.entries).toEqual([
      { id: "id-1", title: "First", text: "Hello world", published: Date.UTC(2026, 11, 7, 12) },
      {
        id: "https://example.org/2",
        title: "Second",
        text: "More",
        published: Date.UTC(2026, 11, 6, 7, 30),
      },
    ]);
  });

  it("strips markup from escaped and CDATA descriptions", () => {
    const feed = parseFeed(
      rss(`
        <item><title>A</title><description>&lt;p&gt;Fish &amp;amp; &lt;b&gt;chips&lt;/b&gt;&lt;/p&gt;</description></item>
        <item><title>B</title><description><![CDATA[<div><p>Line one</p><p>Line two<br/>three</p><script>alert(1)</script></div>]]></description></item>`),
    );
    expect(feed.entries.map((entry) => entry.text)).toEqual(["Fish & chips", "Line one Line two three"]);
  });

  it("prefers the description and falls back to content:encoded", () => {
    const feed = parseFeed(
      rss(`
        <item><title>A</title><description>short</description><content:encoded>long</content:encoded></item>
        <item><title>B</title><content:encoded><![CDATA[<p>long only</p>]]></content:encoded></item>`),
    );
    expect(feed.entries.map((entry) => entry.text)).toEqual(["short", "long only"]);
  });

  it("uses the text as the title of an entry without one and drops a text that repeats the title", () => {
    const feed = parseFeed(
      rss(`
        <item><description>Only text</description></item>
        <item><title>Same</title><description>Same</description></item>`),
    );
    expect(feed.entries.map(({ title, text }) => ({ title, text }))).toEqual([
      { title: "Only text", text: "" },
      { title: "Same", text: "" },
    ]);
  });

  it("skips an entry that has neither a title nor a text", () => {
    const feed = parseFeed(
      rss(`<item><link>https://example.org</link></item><item><title>Kept</title></item>`),
    );
    expect(feed.entries.map((entry) => entry.title)).toEqual(["Kept"]);
  });

  it("identifies an entry without guid and link by its content", () => {
    const [entry] = parseFeed(rss(`<item><title>T</title><description>D</description></item>`)).entries;
    expect(entry?.id).toContain("T");
    expect(entry?.id).toContain("D");
  });

  it("gives an empty title to a feed without one", () => {
    expect(parseFeed(rss("<item><title>x</title></item>", "")).title).toBe("");
  });

  it("reads at most FEED_MAX_ENTRIES entries", () => {
    const items = Array.from(
      { length: FEED_MAX_ENTRIES + 10 },
      (_, i) => `<item><title>n${i}</title></item>`,
    );
    expect(parseFeed(rss(items.join(""))).entries).toHaveLength(FEED_MAX_ENTRIES);
  });

  it("cuts long titles and texts", () => {
    const [entry] = parseFeed(
      rss(`<item><title>${"t".repeat(1000)}</title><description>${"d ".repeat(1000)}</description></item>`),
    ).entries;
    expect(entry?.title).toHaveLength(FEED_TITLE_MAX_LENGTH);
    expect(entry?.text.length).toBeLessThanOrEqual(FEED_TEXT_MAX_LENGTH);
  });
});

// The publication time the reader finds in a pubDate text.
const dateOf = (text: string): number | null =>
  parseFeed(rss(`<item><title>x</title><pubDate>${text}</pubDate></item>`)).entries[0]?.published ?? null;

describe("parseFeed: dates", () => {
  it("reads RFC 822 and ISO 8601", () => {
    expect(dateOf("Mon, 07 Dec 2026 12:00:00 GMT")).toBe(Date.UTC(2026, 11, 7, 12));
    expect(dateOf("2026-12-07T12:00:00Z")).toBe(Date.UTC(2026, 11, 7, 12));
  });

  it("gives null for text that is no date and for implausible years", () => {
    expect(dateOf("yesterday")).toBeNull();
    expect(dateOf("")).toBeNull();
    expect(dateOf("1970-01-01T00:00:00Z")).toBeNull();
    expect(dateOf("2999-01-01T00:00:00Z")).toBeNull();
  });

  it("gives null for an entry without a date", () => {
    expect(parseFeed(rss("<item><title>x</title></item>")).entries[0]?.published).toBeNull();
  });
});

// An Atom document around the given entries.
const atom = (entries: string): string =>
  `<feed xmlns="http://www.w3.org/2005/Atom"><title>Atom feed</title>${entries}</feed>`;

describe("parseFeed: Atom", () => {
  it("reads entries with summary, link and dates", () => {
    const feed = parseFeed(
      atom(`
        <entry><title>One</title><id>urn:1</id><link href="https://example.org/1"/>
          <summary>The summary</summary><content>The content</content>
          <published>2026-12-07T10:00:00Z</published><updated>2026-12-07T11:00:00Z</updated></entry>
        <entry><title>Two</title><link rel="alternate" href="https://example.org/2?a=1&amp;b=2"/>
          <content type="html">&lt;p&gt;Body&lt;/p&gt;</content><updated>2026-12-06T11:00:00Z</updated></entry>`),
    );
    expect(feed.title).toBe("Atom feed");
    expect(feed.entries).toEqual([
      { id: "urn:1", title: "One", text: "The summary", published: Date.UTC(2026, 11, 7, 10) },
      {
        id: "https://example.org/2?a=1&b=2",
        title: "Two",
        text: "Body",
        published: Date.UTC(2026, 11, 6, 11),
      },
    ]);
  });

  it("reads the words of an XHTML summary from its children", () => {
    const [entry] = parseFeed(
      atom(
        `<entry><title>X</title><summary type="xhtml"><div><p>Hello <b>big</b> world</p></div></summary></entry>`,
      ),
    ).entries;
    expect(entry?.text).toBe("Hello big world");
  });

  it("identifies an entry without id and link by its content", () => {
    const [entry] = parseFeed(atom(`<entry><title>T</title><link/></entry>`)).entries;
    expect(entry?.id).toContain("T");
  });
});

describe("parseFeed: RSS 1.0 (RDF)", () => {
  it("reads the items that sit next to the channel", () => {
    const feed = parseFeed(`<?xml version="1.0"?>
      <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/"
               xmlns:dc="http://purl.org/dc/elements/1.1/">
        <channel><title>RDF feed</title></channel>
        <item><title>Item</title><description>Text</description><dc:date>2026-12-07T09:00:00Z</dc:date></item>
      </rdf:RDF>`);
    expect(feed.title).toBe("RDF feed");
    expect(feed.entries.map((entry) => entry.published)).toEqual([Date.UTC(2026, 11, 7, 9)]);
  });
});

describe("parseFeed: input that is not a feed", () => {
  it("refuses documents with another root", () => {
    expect(failureOf("<html><body>hi</body></html>")).toBe("not-feed");
    expect(failureOf("<urlset><url/></urlset>")).toBe("not-feed");
  });

  it("refuses an rss document without a channel", () => {
    expect(failureOf("<rss version='2.0'></rss>")).toBe("not-feed");
    expect(failureOf("<rss/>")).toBe("not-feed");
  });

  it("refuses text and JSON", () => {
    expect(failureOf("just some words")).toBe("not-feed");
    expect(failureOf('{"items":[]}')).toBe("not-feed");
    expect(failureOf("")).toBe("not-feed");
  });

  it("refuses broken markup", () => {
    const broken = [
      "<rss><channel></rss>",
      "</rss>",
      "<rss><channel><title>x</title>",
      "<rss>words",
      "<rss><!-- never closed",
      "<rss><![CDATA[never closed",
      "<rss><?pi never closed",
      "<rss><channel",
      "<rss></rss",
      "< >",
      `<rss a="${"x".repeat(5000)}"></rss>`,
      `<rss>${"</".padEnd(5000, "x")}`,
    ];
    for (const source of broken) expect(failureOf(source)).toBe("malformed");
  });

  it("refuses documents beyond the limits", () => {
    expect(failureOf(`${"<a>".repeat(40)}`)).toBe("too-complex");
    expect(failureOf(`<rss>${"<a/>".repeat(50_001)}</rss>`)).toBe("too-complex");
  });

  it("carries only a code, never a part of the document", () => {
    const error = new FeedParseError("malformed");
    expect(error.name).toBe("FeedParseError");
    expect(error.message).not.toContain("<");
  });
});

describe("parseFeed: hostile input", () => {
  it("skips a DOCTYPE and never expands its entities", () => {
    const feed = parseFeed(`<?xml version="1.0"?>
      <!DOCTYPE rss [
        <!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;">
      ]>
      <rss><channel><title>&b;</title><item><title>x &b; y</title></item></channel></rss>`);
    expect(feed.title).toBe("&b;");
    expect(feed.entries[0]?.title).toBe("x &b; y");
  });

  it("skips a DOCTYPE without an internal subset", () => {
    expect(
      parseFeed(`<!DOCTYPE rss SYSTEM "x.dtd"><rss><channel><title>T</title></channel></rss>`).title,
    ).toBe("T");
  });

  it("refuses a DOCTYPE that is not closed", () => {
    expect(failureOf("<!DOCTYPE rss")).toBe("malformed");
    expect(failureOf("<!DOCTYPE rss [ <!ENTITY a 'b'>")).toBe("malformed");
    expect(failureOf("<!DOCTYPE rss [ <!ENTITY a 'b'> ]")).toBe("malformed");
  });

  it("drops character references that are no text", () => {
    const title = parseFeed(
      rss("", "<title>a&#0;b&#1;c&#xD800;d&#x110000;e&#65;f&#x42;g&#9;h</title>"),
    ).title;
    expect(title).toBe("abcdeAfBg h");
  });

  // A quadratic scan runs into the test timeout here; the linear one takes a fraction of a second. No limit of its
  // own: the mutation run is much slower and has a longer timeout.
  it.each([
    ["declarations", "<!a>"],
    ["long attribute names", "<a " + "b".repeat(4080) + "/>"],
    ["quotes in a tag", "<a " + "'".repeat(4080) + "/>"],
  ])("reads two megabytes of %s without blocking", (_name, piece) => {
    const body = piece.repeat(Math.floor(2_000_000 / piece.length));
    expect(failureOf(`<rss>${body}</rss>`)).toBe("not-feed");
  });

  it("reads an internal subset only from the declaration it belongs to", () => {
    const source = `<!DOCTYPE rss>${rss("<item><title>[a] &gt; b</title></item>")}`;
    expect(parseFeed(source).entries[0]?.title).toBe("[a] > b");
  });

  it("looks for the end of an internal subset only behind its start", () => {
    const source = `<!-- ] --><!DOCTYPE rss [ <!ENTITY a "b"> ]>${rss("<item><title>T</title></item>")}`;
    expect(parseFeed(source).entries[0]?.title).toBe("T");
  });

  it("copes with markup that never closes", () => {
    const text = plainText(`before <script>never closed ${"<script>".repeat(2000)}`, 100);
    expect(text).toBe("before");
  });
});

describe("parseFeed: XML details", () => {
  it("reads attributes with either quote and quoted '>' characters", () => {
    const [entry] = parseFeed(
      `<feed><title>t</title><entry><title>E</title><LINK HREF='https://e.org/?q=a>b' rel="x"/></entry></feed>`,
    ).entries;
    expect(entry?.id).toBe("https://e.org/?q=a>b");
  });

  it("ignores text outside the root and content after it", () => {
    const feed = parseFeed(`﻿  <rss><channel><title>T</title></channel></rss> trailing <junk>`);
    expect(feed.title).toBe("T");
  });

  it("ignores comments and processing instructions inside", () => {
    const feed = parseFeed(
      `<rss><!-- c --><channel><?pi data?><title>T<!-- inner -->U</title></channel></rss>`,
    );
    expect(feed.title).toBe("TU");
  });

  it("resolves the named entities of HTML and leaves unknown ones", () => {
    const text = plainText("a&nbsp;b &ouml;&szlig; &hellip; &unknown; &#8212; &AMP;", 100);
    expect(text).toBe("a b öß … &unknown; — &AMP;");
  });

  it("resolves every named entity of the table to its character", () => {
    const table: Record<string, string> = {
      lt: "<",
      gt: ">",
      amp: "&",
      quot: '"',
      apos: "'",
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
    for (const [name, character] of Object.entries(table)) {
      expect(plainText(`[&${name};]`, 100), name).toBe(`[${character}]`);
    }
    // A no-break space is a space after the white space is collapsed.
    expect(plainText("[&nbsp;]", 100)).toBe("[ ]");
  });
});

describe("plainText", () => {
  it("removes tags, script and style blocks and collapses white space", () => {
    expect(plainText("<p>one</p>\n\n<style>p{}</style><p>  two\tthree </p><SCRIPT>x</SCRIPT>end", 100)).toBe(
      "one two three end",
    );
  });

  it("removes a block whose closing tag is cut off", () => {
    expect(plainText("a<style>x</style", 100)).toBe("a");
    expect(plainText("a<script>x", 100)).toBe("a");
  });

  it("keeps a lone '<' that opens no tag", () => {
    expect(plainText("1 < 2 and 3 > 2", 100)).toBe("1 < 2 and 3 > 2");
  });

  it("cuts the text and drops the white space at the cut", () => {
    expect(plainText("abc def ghi", 4)).toBe("abc");
  });

  it("does not cut an emoji in half", () => {
    expect(plainText("ab\u{1F600}cd", 3)).toBe("ab");
    expect(plainText("ab\u{1F600}cd", 4)).toBe("ab\u{1F600}");
  });

  it("only looks at the beginning of a huge text", () => {
    expect(plainText(`${"a".repeat(50_000)}`, 100_000)).toHaveLength(20_000);
  });
});

// Raw bytes.
const bytes = (...values: number[]): Uint8Array => new Uint8Array(values);

describe("decodeFeedBytes", () => {
  it("reads UTF-8 by default", () => {
    expect(decodeFeedBytes(new TextEncoder().encode("<rss>äö</rss>"))).toBe("<rss>äö</rss>");
  });

  it("follows the encoding of the XML declaration", () => {
    const head = [...new TextEncoder().encode('<?xml version="1.0" encoding="ISO-8859-1"?>')];
    expect(decodeFeedBytes(bytes(...head, 0xe4, 0xf6))).toContain("äö");
  });

  it("falls back to UTF-8 for an encoding it does not know", () => {
    const text = '<?xml version="1.0" encoding="no-such-encoding"?><a>ä</a>';
    expect(decodeFeedBytes(new TextEncoder().encode(text))).toBe(text);
  });
});

/**
 * The title of a feed whose channel title element holds the given markup.
 * @param titleMarkup the inner markup of the channel title
 * @returns the title the reader finds
 */
function channelTitleOf(titleMarkup: string): string {
  return parseFeed(rss("", `<title>${titleMarkup}</title>`)).title;
}

/**
 * The publication time of the one item of an RSS document, with the given markup in the item.
 * @param itemMarkup the markup after the item's title
 * @returns the time, null when the entry has none
 */
function itemDateOf(itemMarkup: string): number | null {
  return parseFeed(rss(`<item><title>x</title>${itemMarkup}</item>`)).entries[0]?.published ?? null;
}

/**
 * A document whose root start tag has one attribute of the given length.
 * @param padding the length of the attribute value
 * @returns the document
 */
function rssWithAttribute(padding: number): string {
  return `<rss a="${"x".repeat(padding)}"></rss>`;
}

/**
 * A valid RSS document whose closing root tag has white space before its ">".
 * @param spaces how many spaces
 * @returns the document
 */
function rssClosedAfter(spaces: number): string {
  return `<rss><channel><title>T</title></channel></rss${" ".repeat(spaces)}>`;
}

/**
 * A document of nested elements that are all closed.
 * @param depth how many levels
 * @returns the document
 */
function nestedAnchors(depth: number): string {
  return "<a>".repeat(depth) + "</a>".repeat(depth);
}

describe("FeedParseError: messages", () => {
  it("has a different message for each failure class", () => {
    const kinds: FeedParseKind[] = ["not-feed", "malformed", "too-complex"];
    const messages = kinds.map((kind) => new FeedParseError(kind).message);
    expect(new Set(messages).size).toBe(kinds.length);
    for (const message of messages) expect(message).not.toBe("");
  });
});

describe("character references: boundaries", () => {
  it("keeps the space, line feed and carriage return references as white space", () => {
    expect(plainText("a&#32;b", 100)).toBe("a b");
    expect(plainText("a&#10;b", 100)).toBe("a b");
    expect(plainText("a&#13;b", 100)).toBe("a b");
  });

  it("keeps the code points right after the surrogate range and the last valid one", () => {
    expect(plainText("a&#xE000;b", 100)).toBe("a\uE000b");
    expect(plainText("a&#x10FFFF;b", 100)).toBe("a\u{10FFFF}b");
  });

  it("drops the last code point of the surrogate range", () => {
    expect(plainText("a&#xDFFF;b", 100)).toBe("ab");
  });

  it("reads a hexadecimal reference with an upper-case x", () => {
    expect(plainText("&#X41;", 100)).toBe("A");
  });
});

describe("parseXml: start tags", () => {
  it("accepts a start tag that ends at the last position inside the length limit", () => {
    expect(failureOf(rssWithAttribute(4086))).toBe("not-feed");
    expect(failureOf(rssWithAttribute(4087))).toBe("malformed");
  });

  it("does not end a tag at a '>' inside a double-quoted attribute", () => {
    const [entry] = parseFeed(
      `<feed><title>t</title><entry><title>E</title><link href="https://e.org/?q=a>b"/></entry></feed>`,
    ).entries;
    expect(entry?.id).toBe("https://e.org/?q=a>b");
  });

  it("reads an attribute with white space around the equals sign", () => {
    const [entry] = parseFeed(
      `<feed><title>t</title><entry><title>E</title><link href = "https://e.org/x"/></entry></feed>`,
    ).entries;
    expect(entry?.id).toBe("https://e.org/x");
  });

  it("takes the name of a self-closing tag without attributes without the slash", () => {
    const feed = parseFeed("<rss><channel/></rss>");
    expect(feed.title).toBe("");
    expect(feed.entries.length).toBe(0);
  });

  it("refuses a tag without a name, also when it closes itself", () => {
    expect(failureOf("< />")).toBe("malformed");
    expect(failureOf("<>")).toBe("malformed");
  });
});

describe("parseXml: declarations, comments and instructions", () => {
  it("ends a DOCTYPE without internal subset at its own '>' even when a '[' follows later", () => {
    const feed = parseFeed(`<!DOCTYPE rss><rss><channel><title>a [b] c</title></channel></rss>`);
    expect(feed.title).toBe("a [b] c");
  });

  it("continues right after the '>' that closes a declaration", () => {
    expect(failureOf("<!DOCTYPE x<>")).toBe("not-feed");
    const feed = parseFeed(`<!DOCTYPE rss [ ]<><rss><channel><title>T</title></channel></rss>`);
    expect(feed.title).toBe("T");
  });

  it("ends a comment at the first '-->' after its start, also when '>' and '-->' stand in the text", () => {
    expect(channelTitleOf("T<!-- a > b -->U")).toBe("TU");
    expect(channelTitleOf("a --><!-- x -->b")).toBe("a -->b");
    expect(channelTitleOf("T<!--a--><!--b-->U")).toBe("TU");
  });

  it("ends a CDATA section at its own ']]>', also next to another one", () => {
    expect(channelTitleOf("<![CDATA[a]]><![CDATA[b]]>")).toBe("ab");
  });

  it("leaves out the whole of a processing instruction, also next to another one", () => {
    expect(channelTitleOf("T<?pi data?>U")).toBe("TU");
    expect(channelTitleOf("T<?a?><?b?>U")).toBe("TU");
  });

  it("keeps the text pieces around child elements in document order", () => {
    expect(channelTitleOf("<i/>X<i/>Y")).toBe("X Y");
  });
});

describe("parseXml: closing tags and limits", () => {
  it("refuses a closing tag that is cut off even when its name would match", () => {
    expect(failureOf("<a></a ")).toBe("malformed");
  });

  it("refuses closing tags that come in the wrong order even when all are closed", () => {
    expect(failureOf("<rss><channel><title>T</title></rss></channel>")).toBe("malformed");
  });

  it("ignores white space inside a closing tag", () => {
    expect(parseFeed("<rss><channel><title>T</title></channel></rss\n>").title).toBe("T");
  });

  it("accepts a closing tag of the longest length and refuses one that is a character longer", () => {
    expect(parseFeed(rssClosedAfter(4091)).title).toBe("T");
    expect(failureOf(rssClosedAfter(4092))).toBe("malformed");
  });

  it("accepts exactly the most elements and refuses one more", () => {
    expect(failureOf(`<rss>${"<a/>".repeat(49_999)}</rss>`)).toBe("not-feed");
    expect(failureOf(`<rss>${"<a/>".repeat(50_000)}</rss>`)).toBe("too-complex");
  });

  it("accepts exactly the deepest nesting and refuses one level more", () => {
    expect(failureOf(nestedAnchors(32))).toBe("not-feed");
    expect(failureOf(nestedAnchors(33))).toBe("too-complex");
  });

  it("stops at a root that closes itself and does not take a later element as the root", () => {
    expect(failureOf(`<junk/>${rss("<item><title>x</title></item>")}`)).toBe("not-feed");
  });

  it("refuses a root that is no feed even when it has a channel", () => {
    expect(failureOf("<html><channel><title>T</title></channel></html>")).toBe("not-feed");
  });
});

describe("plainText: blocks and cuts", () => {
  it("removes a script block that comes before a style block", () => {
    expect(plainText("<script>x</script> mid <style>y</style>", 100)).toBe("mid");
  });

  it("keeps a lone high surrogate at the end when the text is not longer than the limit", () => {
    const text = `a${String.fromCharCode(0xd83d)}`;
    expect(plainText(text, 2)).toBe(text);
    expect(plainText(text, 5)).toBe(text);
  });
});

describe("parseFeed: dates and identities", () => {
  it("accepts the oldest accepted time and refuses the first one after the newest", () => {
    expect(dateOf("1990-01-01T00:00:00Z")).toBe(Date.UTC(1990, 0, 1));
    expect(dateOf("2099-12-31T23:59:59Z")).toBe(Date.UTC(2099, 11, 31, 23, 59, 59));
    expect(dateOf("2100-01-01T00:00:00Z")).toBeNull();
  });

  it("reads an ISO date that is wrapped in white space", () => {
    expect(dateOf("\n  2026-12-07T12:00:00Z\n")).toBe(Date.UTC(2026, 11, 7, 12));
  });

  it("falls back to the published and updated elements of an RSS item", () => {
    expect(itemDateOf("<published>2026-12-07T12:00:00Z</published>")).toBe(Date.UTC(2026, 11, 7, 12));
    expect(itemDateOf("<updated>2026-12-06T12:00:00Z</updated>")).toBe(Date.UTC(2026, 11, 6, 12));
  });

  it("trims the guid and falls back to the content when it is only white space", () => {
    const feed = parseFeed(
      rss(`
        <item><title>A</title><guid>
          id-7 </guid></item>
        <item><title>T</title><description>D</description><guid>   </guid></item>`),
    );
    expect(feed.entries[0]?.id).toBe("id-7");
    expect(feed.entries[1]?.id).toContain("T");
    expect(feed.entries[1]?.id).toContain("D");
  });

  it("cuts a very long guid", () => {
    const [entry] = parseFeed(rss(`<item><title>A</title><guid>${"g".repeat(3000)}</guid></item>`)).entries;
    expect(entry?.id.length).toBe(2048);
  });
});

const declared = (encoding: string): string =>
  `<?xml version="1.0" encoding="${encoding}"?><rss><channel><item><title>Äpfel</title></item></channel></rss>`;
const titlesOf = (body: Uint8Array, contentType?: string | null): string[] =>
  parseFeed(decodeFeedBytes(body, contentType)).entries.map((entry) => entry.title);
const latin1 = (text: string): Uint8Array => new Uint8Array(Buffer.from(text, "latin1"));

describe("decodeFeedBytes: byte order mark and Content-Type", () => {
  it("reads a UTF-16 feed by its byte order mark (little and big endian)", () => {
    const le = Buffer.from(declared("UTF-16"), "utf16le");
    expect(titlesOf(bytes(0xff, 0xfe, ...le))).toEqual(["Äpfel"]);
    const be = Buffer.from(le).swap16();
    expect(titlesOf(bytes(0xfe, 0xff, ...be))).toEqual(["Äpfel"]);
  });

  it("lets a UTF-8 byte order mark win over the declaration and the header", () => {
    const body = bytes(0xef, 0xbb, 0xbf, ...Buffer.from(declared("ISO-8859-1"), "utf8"));
    expect(titlesOf(body, "text/xml; charset=ISO-8859-1")).toEqual(["Äpfel"]);
  });

  it("lets the charset of the header win over the declaration", () => {
    expect(titlesOf(latin1(declared("UTF-8")), "application/rss+xml; charset=windows-1252")).toEqual([
      "Äpfel",
    ]);
  });

  it("reads the charset of a header without a declaration, also quoted and in another case", () => {
    const body = latin1("<rss><channel><item><title>Äpfel</title></item></channel></rss>");
    expect(titlesOf(body, 'text/xml; CHARSET="iso-8859-1"')).toEqual(["Äpfel"]);
    expect(titlesOf(body, "text/xml;charset=iso-8859-1; foo=bar")).toEqual(["Äpfel"]);
  });

  it("uses the declaration when the header names no charset or one the runtime does not know", () => {
    expect(titlesOf(latin1(declared("ISO-8859-1")), "text/xml")).toEqual(["Äpfel"]);
    expect(titlesOf(latin1(declared("ISO-8859-1")), "text/xml; charset=no-such-encoding")).toEqual(["Äpfel"]);
    expect(titlesOf(latin1(declared("ISO-8859-1")), null)).toEqual(["Äpfel"]);
  });

  it("reads a document that says UTF-16 without being it as UTF-8", () => {
    expect(titlesOf(new TextEncoder().encode(declared("UTF-16")))).toEqual(["Äpfel"]);
    expect(titlesOf(new TextEncoder().encode(declared("utf16")))).toEqual(["Äpfel"]);
  });

  it("does not take a part of a byte order mark for one", () => {
    // One byte of the mark is another one: latin-1 text, read by the declaration.
    for (const start of [
      [0xef, 0xbb, 0x41],
      [0xef, 0x41, 0xbf],
      [0x41, 0xbb, 0xbf],
      [0xff, 0x41],
      [0x41, 0xfe],
      [0xfe, 0x41],
      [0x41, 0xff],
    ]) {
      const text = decodeFeedBytes(bytes(...start, ...latin1(declared("ISO-8859-1"))));
      expect(text).toBe(String.fromCharCode(...start) + declared("ISO-8859-1"));
    }
  });
});

describe("decodeFeedBytes: declaration", () => {
  it("reads an encoding declaration with white space around the equals sign", () => {
    const head = [...new TextEncoder().encode('<?xml version="1.0" encoding = "ISO-8859-1"?>')];
    expect(decodeFeedBytes(bytes(...head, 0xe4, 0xf6))).toContain("äö");
  });
});
