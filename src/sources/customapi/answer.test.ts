import { describe, expect, it } from "vitest";
import { AnswerError, isDataObject, readAnswer, isTooWide } from "./answer";
import type { AnswerErrorKind } from "./answer";

// Why an answer is refused.
function failureOf(source: string): AnswerErrorKind {
  try {
    readAnswer(source);
  } catch (error) {
    if (error instanceof AnswerError) return error.kind;
    throw error;
  }
  throw new Error("Expected the answer to be refused.");
}

describe("readAnswer: JSON", () => {
  it("reads objects, lists and single values, also with white space around", () => {
    expect(readAnswer(' {"a":[1,null,true]}\n')).toEqual({ format: "json", data: { a: [1, null, true] } });
    expect(readAnswer("21.5").data).toBe(21.5);
  });

  it("keeps names such as __proto__ as data", () => {
    const { data } = readAnswer('{"__proto__":{"x":1}}');
    expect(isDataObject(data) && Object.hasOwn(data, "__proto__")).toBe(true);
    expect(({} as Record<string, unknown>)["x"]).toBeUndefined();
  });

  it("refuses anything else without quoting it", () => {
    expect(failureOf("")).toBe("unreadable");
    expect(failureOf('{"password":')).toBe("unreadable");
    const error = new AnswerError("unreadable");
    expect(error.name).toBe("AnswerError");
  });
});

describe("readAnswer: XML", () => {
  it("makes elements to values, attributes to @names and repeated elements to lists", () => {
    const { format, data } = readAnswer(
      '<?xml version="1.0"?><house id="7"><room>Cellar</room><room floor="0">Hall</room><temp unit="C"> 21.5 </temp><empty/></house>',
    );
    expect(format).toBe("xml");
    expect(data).toEqual({
      "@id": "7",
      room: ["Cellar", { "@floor": "0", "#text": "Hall" }],
      temp: { "@unit": "C", "#text": "21.5" },
      empty: "",
    });
  });

  it("joins the text around an element, also after white space in front", () => {
    expect(readAnswer(" \n <a>one<b>2</b> two</a>")).toEqual({
      format: "xml",
      data: { b: "2", "#text": "one two" },
    });
  });

  it("reads a document of one text", () => {
    expect(readAnswer("<temp>21</temp>").data).toBe("21");
  });

  it("keeps an element named __proto__ as data", () => {
    const { data } = readAnswer("<a><__proto__>1</__proto__><b>2</b></a>");
    expect(isDataObject(data) && Object.hasOwn(data, "__proto__")).toBe(true);
    expect(Object.getPrototypeOf(data)).toBe(Object.prototype);
  });

  it("tells a web page, broken XML and too complex XML apart", () => {
    expect(failureOf("<!DOCTYPE html><html><body>Login</body></html>")).toBe("html");
    expect(failureOf("<!-- x --><html lang='en'>")).toBe("html");
    expect(failureOf('<?xml version="1.0"?>\n\n<!-- a -->\n <!-- b -->\n<!doctype  HTML>')).toBe("html");
    expect(readAnswer("<page><html >x</html ></page>").data).toEqual({ html: "x" });
    expect(readAnswer("<htmlish>x</htmlish>").data).toBe("x");
    expect(failureOf("<a><b></a>")).toBe("unreadable");
    expect(failureOf("<!-- nothing -->")).toBe("unreadable");
    expect(failureOf("<a>".repeat(40))).toBe("too-complex");
  });

  it("does not expand the entities of a DOCTYPE", () => {
    const { data } = readAnswer('<!DOCTYPE a [<!ENTITY b "bbbb">]><a>&b;&b;</a>');
    expect(data).toBe("&b;&b;");
  });
});

describe("isDataObject", () => {
  it("is true for objects only", () => {
    expect(isDataObject({})).toBe(true);
    for (const value of [null, undefined, [], "x", 1, false]) expect(isDataObject(value)).toBe(false);
  });
});

describe("readAnswer: long whole numbers", () => {
  it("keeps every digit of one that does not fit into a number", () => {
    const { data } = readAnswer(
      '{"id":12345678901234567890,"minus":-9007199254740993,"safe":9007199254740991,"big":1e300,' +
        '"part":0.1234567890123456789,"text":"12345678901234567890"}',
    );
    expect(data).toEqual({
      id: "12345678901234567890",
      minus: "-9007199254740993",
      safe: 9007199254740991,
      big: 1e300,
      part: 0.12345678901234568,
      text: "12345678901234567890",
    });
  });

  it("finds the shortest one that does not fit, also without another digit beside it", () => {
    expect(readAnswer('{"id":9007199254740993}').data).toEqual({ id: "9007199254740993" });
    expect(readAnswer('{"id":9007199254740992.5}').data).toEqual({ id: 9007199254740992 });
  });

  it("keeps __proto__ as data with them", () => {
    const { data } = readAnswer('{"__proto__":{"x":12345678901234567890}}');
    expect(isDataObject(data) && Object.hasOwn(data, "__proto__")).toBe(true);
    expect(({} as Record<string, unknown>)["x"]).toBeUndefined();
  });

  it("still reads an answer that is nested very deeply", () => {
    const depth = 100_000;
    const source = `${"[".repeat(depth)}12345678901234567890${"]".repeat(depth)}`;
    expect(Array.isArray(readAnswer(source).data)).toBe(true);
  });
});

const zeros = (count: number): number[] => Array.from({ length: count }, () => 0);

describe("isTooWide", () => {
  it("finds one long list beside many others, also further inside", () => {
    const wide = Object.fromEntries(zeros(100).map((_, index) => [`k${index}`, []]));
    expect(isTooWide([{ a: { ...wide, long: zeros(10_000) } }])).toBe(true);
    expect(isTooWide([{ a: { ...wide, long: zeros(1000) } }])).toBe(false);
  });

  it("lets as many values pass as there may be, but not one row more", () => {
    const others = Object.fromEntries(zeros(49).map((_, index) => [`k${index}`, []]));
    expect(isTooWide({ ...others, long: zeros(10_000) })).toBe(false);
    expect(isTooWide({ ...others, long: zeros(10_001) })).toBe(true);
  });

  it("counts only lists, whatever else stands beside them", () => {
    const others = Object.fromEntries(zeros(49).map((_, index) => [`k${index}`, []]));
    expect(isTooWide({ ...others, long: zeros(10_001), note: 1, none: null })).toBe(true);
  });

  it("lets a long list of entries pass", () => {
    expect(isTooWide(zeros(600_000))).toBe(false);
    expect(isTooWide({ list: zeros(100_000), more: 1 })).toBe(false);
    expect(isTooWide(null)).toBe(false);
  });
});
