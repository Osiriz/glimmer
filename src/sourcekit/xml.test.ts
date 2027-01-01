import { describe, expect, it } from "vitest";
import { decodeXmlBytes, parseXml, XmlError } from "./xml";
import type { XmlElement, XmlErrorKind } from "./xml";

// The failure code of a text that cannot be read.
function failureOf(source: string, ignoreCase = false): XmlErrorKind {
  try {
    parseXml(source, ignoreCase);
  } catch (error) {
    if (error instanceof XmlError) return error.kind;
    throw error;
  }
  throw new Error("Expected the text to be refused.");
}

// The more thorough tests of the markup go through the feed reader (sources/rss/feed.test.ts), which uses this one.
describe("parseXml", () => {
  it("keeps the case of names and attributes", () => {
    const root = parseXml('<Root Unit="kW"><inverterPower>5</inverterPower></Root>');
    expect(root.name).toBe("Root");
    expect(root.attributes["Unit"]).toBe("kW");
    expect(root.children[0]?.name).toBe("inverterPower");
    expect(root.children[0]?.content).toEqual(["5"]);
  });

  it("reads names in lower case when asked to, also with a closing tag in another case", () => {
    const root = parseXml('<Root Unit="kW"></ROOT>', true);
    expect(root.name).toBe("root");
    expect(root.attributes["unit"]).toBe("kW");
    expect(failureOf("<Root></ROOT>")).toBe("malformed");
  });

  it("tells what is wrong without quoting the text", () => {
    expect(failureOf("")).toBe("no-element");
    expect(failureOf("just text")).toBe("no-element");
    expect(failureOf("<secret>")).toBe("malformed");
    expect(failureOf("<a>".repeat(33))).toBe("too-complex");
    const error = new XmlError("malformed");
    expect(error.name).toBe("XmlError");
    expect(error.message).not.toContain("<");
  });

  it("takes __proto__ as a name like any other", () => {
    const root = parseXml('<a __proto__="x"/>');
    expect(Object.keys(root.attributes)).toEqual(["__proto__"]);
    expect(({} as Record<string, unknown>)["x"]).toBeUndefined();
  });
});

// Raw bytes.
const bytes = (...values: number[]): Uint8Array => new Uint8Array(values);

describe("decodeXmlBytes", () => {
  it("reads UTF-8 by default", () => {
    expect(decodeXmlBytes(new TextEncoder().encode("<rss>äö</rss>"))).toBe("<rss>äö</rss>");
  });

  it("follows the encoding of the XML declaration", () => {
    const head = [...new TextEncoder().encode('<?xml version="1.0" encoding="ISO-8859-1"?>')];
    expect(decodeXmlBytes(bytes(...head, 0xe4, 0xf6))).toContain("äö");
  });

  it("falls back to UTF-8 for an encoding it does not know", () => {
    const text = '<?xml version="1.0" encoding="no-such-encoding"?><a>ä</a>';
    expect(decodeXmlBytes(new TextEncoder().encode(text))).toBe(text);
  });
});

const declared = (encoding: string): string =>
  `<?xml version="1.0" encoding="${encoding}"?><rss><channel><item><title>Äpfel</title></item></channel></rss>`;
const titlesOf = (body: Uint8Array, contentType?: string | null): string[] => {
  const texts = (element: XmlElement): string[] =>
    element.content.flatMap((part) => (typeof part === "string" ? [part] : texts(part)));
  return texts(parseXml(decodeXmlBytes(body, contentType)));
};
const latin1 = (text: string): Uint8Array => new Uint8Array(Buffer.from(text, "latin1"));

describe("decodeXmlBytes: byte order mark and Content-Type", () => {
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
      const text = decodeXmlBytes(bytes(...start, ...latin1(declared("ISO-8859-1"))));
      expect(text).toBe(String.fromCharCode(...start) + declared("ISO-8859-1"));
    }
  });
});

describe("decodeXmlBytes: declaration", () => {
  it("reads an encoding declaration with white space around the equals sign", () => {
    const head = [...new TextEncoder().encode('<?xml version="1.0" encoding = "ISO-8859-1"?>')];
    expect(decodeXmlBytes(bytes(...head, 0xe4, 0xf6))).toContain("äö");
  });
});

describe("parseXml and text in pieces", () => {
  it("joins the text around a comment", () => {
    expect(parseXml("<a>x<!--c-->y</a>").content).toEqual(["xy"]);
  });

  it("does not take the name of a tag for an attribute", () => {
    expect({ ...parseXml('<a ="x"></a>').attributes }).toEqual({});
  });

  it("finds the charset of a header with a space before the equals sign", () => {
    const latin = Uint8Array.of(0xe4);
    expect(decodeXmlBytes(latin, "text/xml; charset =iso-8859-1")).toBe("\u00e4");
  });
});
