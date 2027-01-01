import { describe, expect, it } from "vitest";
import { CALENDAR_TEXT_MAX_LENGTH } from "../model";
import { decodeCalendarBytes, nameOf, plainText, readLine, unfoldedLines } from "./lines";

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);

// "Mü" with a fold between the two bytes of its second character.
const folded = (lineBreak: number[]): Uint8Array =>
  Uint8Array.of(0x4d, 0xc3, ...lineBreak, 0xbc, 0x0d, 0x0a, 0x0a, 0x0d, 0x4e);

describe("unfoldedLines", () => {
  it("joins lines folded with a space or a tab, after CRLF and LF", () => {
    const text = "SUMMARY:one\r\n  two\r\n\tthree\nLOCATION:a\n b\r\nEND:X";
    expect([...unfoldedLines(text)]).toEqual(["SUMMARY:one twothree", "LOCATION:ab", "END:X"]);
  });

  it("leaves out empty lines", () => {
    expect([...unfoldedLines("\r\n\nA:1\r\n\r\n\nB:2\r\n")]).toEqual(["A:1", "B:2"]);
    expect([...unfoldedLines("")]).toEqual([]);
  });
});

describe("readLine", () => {
  it("reads the name, the parameters and the value", () => {
    const line = readLine("dtstart;Value=DATE-TIME;tzid=Europe/Berlin:20261225T100000");
    expect(line?.name).toBe("DTSTART");
    expect(line?.value).toBe("20261225T100000");
    expect([...(line?.parameters ?? [])]).toEqual([
      ["VALUE", "DATE-TIME"],
      ["TZID", "Europe/Berlin"],
    ]);
  });

  it("keeps separators inside quotes and in the value", () => {
    const line = readLine('X;TZID="(UTC+01:00) Berlin; Bern, Rome";MEMBER="a","b":v:w;x="');
    expect(line?.parameters.get("TZID")).toBe("(UTC+01:00) Berlin; Bern, Rome");
    expect(line?.parameters.get("MEMBER")).toBe("a");
    expect(line?.value).toBe('v:w;x="');
  });

  it("takes the first of several values and an unclosed quote as far as it goes", () => {
    expect(readLine("X;A=one,two:")?.parameters.get("A")).toBe("one");
    expect(readLine('X;A=one,"two":')?.parameters.get("A")).toBe("one");
    expect(readLine('X;A=1;B=x"y"z:')?.parameters.get("B")).toBe('x"y"z');
  });

  it("forgives blanks around the parts", () => {
    const line = readLine('dtstart ; tzid = " Europe/Berlin " ; X = one ,two:v');
    expect(line?.name).toBe("DTSTART");
    expect([...(line?.parameters ?? [])]).toEqual([
      ["TZID", "Europe/Berlin"],
      ["X", "one"],
    ]);
  });

  it("passes over a parameter without a value", () => {
    const line = readLine("X;BROKEN;A=1:v");
    expect([...(line?.parameters ?? [])]).toEqual([["A", "1"]]);
    // The name is no parameter, whatever it looks like.
    expect([...(readLine("XA=1:v")?.parameters ?? [])]).toEqual([]);
  });

  it("refuses a line without a value", () => {
    expect(readLine("no colon here")).toBeNull();
    expect(readLine('X;A="never closed:v')).toBeNull();
  });
});

describe("nameOf", () => {
  it("reads the name alone", () => {
    expect(nameOf("summary;LANGUAGE=de:x")).toBe("SUMMARY");
    expect(nameOf("BEGIN:VEVENT")).toBe("BEGIN");
    expect(nameOf("nothing")).toBe("");
  });
});

describe("plainText", () => {
  it("resolves the escapes and keeps an unknown one", () => {
    expect(plainText("a\\, b\\; c\\\\d")).toBe("a, b; c\\d");
    expect(plainText("C:\\temp\\")).toBe("C:\\temp\\");
  });

  it("makes one line of it", () => {
    expect(plainText("  one\\ntwo\\N\\n three\t\u0000\u0085\u00a0\u2028\u2029four \\n")).toBe(
      "one two three four",
    );
    expect(plainText("\\n")).toBe("");
    // The ends of the ranges of characters that show nothing.
    expect(plainText("a\u007fb\u2069c")).toBe("a b c");
  });

  it("cuts a long text without splitting a character", () => {
    expect(plainText("a\u202Eb\u2066c\u200B\uFEFFd")).toBe("a b c d");
    // Joined emoji and marks of a script stay whole.
    expect(plainText("👩\u200D💻 \u200F")).toBe("👩\u200D💻 \u200F");
    expect(plainText("x".repeat(CALENDAR_TEXT_MAX_LENGTH + 5))).toHaveLength(CALENDAR_TEXT_MAX_LENGTH);
    const cut = plainText(`${"x".repeat(CALENDAR_TEXT_MAX_LENGTH - 1)}😀`);
    expect(cut).toBe("x".repeat(CALENDAR_TEXT_MAX_LENGTH - 1));
    expect(plainText(`${"x ".repeat(CALENDAR_TEXT_MAX_LENGTH)}`).length).toBeLessThanOrEqual(
      CALENDAR_TEXT_MAX_LENGTH,
    );
  });
});

describe("decodeCalendarBytes", () => {
  it("reads UTF-8 and drops the byte order mark", () => {
    expect(decodeCalendarBytes(bytesOf("\ufeffSUMMARY:Müll"))).toBe("SUMMARY:Müll");
  });

  it("reads anything else as windows-1252", () => {
    expect(decodeCalendarBytes(Uint8Array.of(0x4d, 0xfc, 0x6c, 0x6c, 0x20, 0x80))).toBe("Müll €");
  });

  it("reads UTF-8 that was folded in the middle of a character", () => {
    for (const lineBreak of [
      [0x0d, 0x0a, 0x20],
      [0x0a, 0x09],
    ]) {
      expect(decodeCalendarBytes(folded(lineBreak))).toBe("Mü\r\n\n\rN");
    }
    // A blank inside a line is no fold.
    expect(decodeCalendarBytes(Uint8Array.of(...folded([0x0a, 0x20]), 0x20, 0x4e))).toBe("Mü\r\n\n\rN N");
  });
});
