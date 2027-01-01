import { describe, expect, it } from "vitest";
import {
  commandReport,
  commandText,
  frameText,
  namesAigo,
  parseReply,
  pictureReports,
  REPLY_TEXT_MAX,
  showsRealtimeDisplay,
  SLICE_BYTES,
  TEXT_PANELS,
  textPanelOf,
  unframeReport,
} from "./textPanels";

/**
 * The bytes of one report.
 * @param bytes the bytes
 * @returns them as a Uint8Array
 */
const reportOf = (...bytes: number[]) => Uint8Array.from(bytes);

describe("the identity of the three displays", () => {
  it("is matched by its exact IDs", () => {
    expect(textPanelOf(0x264a, 0x2347)).toBe(TEXT_PANELS.thermaltake);
    expect(textPanelOf(0x2516, 0x023a)).toBe(TEXT_PANELS.coolerMaster);
    expect(textPanelOf(0x1d6b, 0x0103)).toBe(TEXT_PANELS.aigo);
    expect(textPanelOf(0x1d6b, 0x0106)).toBeUndefined();
    expect(textPanelOf(0x0416, 0x5302)).toBeUndefined();
    expect(textPanelOf()).toBeUndefined();
  });

  it("takes AIGO only with a name that says so", () => {
    expect(namesAigo("Aigo USB Device")).toBe(true);
    expect(namesAigo("AIGO screen")).toBe(true);
    expect(namesAigo("Not that one")).toBe(false);
    expect(namesAigo(undefined)).toBe(false);
  });

  it("slices every picture into 1000-byte pieces", () => {
    for (const config of Object.values(TEXT_PANELS)) {
      expect(config.reportBytes - config.pictureDataOffset).toBe(SLICE_BYTES);
    }
  });
});

describe("the framing of the text", () => {
  it("frames the bytes of the worked-out example", () => {
    // Text bytes 5A 5B 41: length 8, checksum FE, both 5A escaped.
    expect(frameText("\x5a\x5b\x41")).toEqual(
      Uint8Array.of(0x5a, 0x00, 0x08, 0x5b, 0x01, 0x5b, 0x02, 0x41, 0xfe, 0x5a),
    );
  });

  it("escapes a checksum that is itself a 5A", () => {
    // Text byte 54: length 6, checksum 5A, which is escaped as 5B 01.
    expect(frameText("\x54")).toEqual(Uint8Array.of(0x5a, 0x00, 0x06, 0x54, 0x5b, 0x01, 0x5a));
  });

  it("refuses a text that does not fit into the frame", () => {
    expect(() => frameText("x".repeat(0xffff))).toThrow();
  });
});

describe("unframeReport", () => {
  it("reads the text between the markers", () => {
    const framed = frameText("1 200\r\nAckNumber=1\r\n\r\n");
    const full = new Uint8Array(1024);
    full.set(framed);
    expect(unframeReport(full, REPLY_TEXT_MAX)).toMatchObject({ lengthWrong: false, sumWrong: false });
    expect(unframeReport(full, REPLY_TEXT_MAX)!.text).toBe("1 200\r\nAckNumber=1\r\n\r\n");
  });

  it("unescapes the markers of a text and takes a broken escape as it is", () => {
    // A text may hold the bytes of the framing itself: 5A and 5B are escaped on the way.
    const framed = frameText('{"answer":"a\x5aZ\x5bb"}');
    const full = new Uint8Array(1024);
    full.set(framed);
    const read = unframeReport(full, REPLY_TEXT_MAX);
    expect(read!.text).toBe('{"answer":"a\x5aZ\x5bb"}');
    expect(read!.lengthWrong).toBe(false);
    // An escape that lost its second byte inside the frame: the byte is taken as it is, and the checksum noted.
    const broken = Uint8Array.from(frameText("xy"));
    broken[broken.length - 2] = 0x5b;
    const read2 = unframeReport(broken, REPLY_TEXT_MAX)!;
    expect(read2.text).toBe("xy");
    expect(read2.sumWrong).toBe(true);
  });

  it("starts at the first marker, even when the report begins with anything", () => {
    const framed = frameText("1 200\r\n");
    const withPrefix = new Uint8Array(1024);
    withPrefix.set(Uint8Array.of(0x20, 0x01), 0);
    withPrefix.set(framed, 2);
    expect(unframeReport(withPrefix, REPLY_TEXT_MAX)!.text).toBe("1 200\r\n");
  });

  it("notes a wrong length and a wrong checksum instead of failing", () => {
    const framed = frameText("1 200\r\n");
    const lies = Uint8Array.from(framed);
    lies[1] = 0x7f;
    expect(unframeReport(lies, REPLY_TEXT_MAX)).toMatchObject({ lengthWrong: true, sumWrong: true });
    const wrongSum = Uint8Array.from(framed);
    wrongSum[wrongSum.length - 2] = (wrongSum[wrongSum.length - 2]! + 1) & 0xff;
    expect(unframeReport(wrongSum, REPLY_TEXT_MAX)).toMatchObject({ lengthWrong: false, sumWrong: true });
  });

  it("takes nothing for a frame where there is none", () => {
    expect(unframeReport(new Uint8Array(1024), REPLY_TEXT_MAX)).toBeNull();
    expect(unframeReport(reportOf(0x5a, 0x00, 0x08, 0x41), REPLY_TEXT_MAX)).toBeNull();
    expect(unframeReport(new Uint8Array(0), REPLY_TEXT_MAX)).toBeNull();
    // Two markers with nothing between them: an empty text, noted as too short.
    expect(unframeReport(reportOf(0x5a, 0x5a), REPLY_TEXT_MAX)).toMatchObject({
      text: "",
      lengthWrong: true,
      sumWrong: false,
    });
  });

  it("cuts a text off that is longer than its limit", () => {
    const text = "x".repeat(600);
    const full = new Uint8Array(1024);
    full.set(frameText(text));
    const read = unframeReport(full, REPLY_TEXT_MAX)!;
    expect(read.lengthWrong).toBe(true);
    expect(read.text.length).toBe(REPLY_TEXT_MAX);
  });
});

describe("the command text", () => {
  it("is pinned for the Thermaltake, with its headers and its fixed sequence number", () => {
    expect(commandText(TEXT_PANELS.thermaltake, "POST conn 1", undefined, 112, 0)).toBe(
      "POST conn 1\r\nSeqNumber=112\r\nContentType=json\r\nContentLength=0\r\n\r\n",
    );
    expect(commandText(TEXT_PANELS.thermaltake, "POST realtimeDisplay 1", '{"enable":true}', 112, 0)).toBe(
      'POST realtimeDisplay 1\r\nSeqNumber=112\r\nContentType=json\r\nContentLength=15\r\n\r\n{"enable":true}',
    );
  });

  it("is pinned for the Cooler Master, with its Date in seconds", () => {
    expect(
      commandText(TEXT_PANELS.coolerMaster, "POST realtimeDisplay 1", '{"enable":true}', 1, 1795600000123),
    ).toBe(
      'POST realtimeDisplay 1\r\nSeqNumber=1\r\nDate=1795600000\r\nContentType=json\r\nContentLength=15\r\n\r\n{"enable":true}',
    );
  });

  it("is pinned for AIGO, without the header lines of a bodyless command", () => {
    expect(commandText(TEXT_PANELS.aigo, "POST conn 1", undefined, 0, 1795600000123)).toBe(
      "POST conn 1\r\nSeqNumber=0\r\nDate=1795600000123\r\n\r\n",
    );
    expect(commandText(TEXT_PANELS.aigo, "STATE all 1", '{"heartbeat":1}', 1, 1795600000123)).toBe(
      'STATE all 1\r\nSeqNumber=1\r\nDate=1795600000123\r\nContentType=json\r\nContentLength=15\r\n\r\n{"heartbeat":1}',
    );
  });

  it("fits into one report of its display", () => {
    for (const config of Object.values(TEXT_PANELS)) {
      const text = commandText(config, "POST conn 1", undefined, 1, 0);
      expect(commandReport(config, text).length).toBe(config.reportBytes);
    }
  });

  it("refuses a command that does not fit into one report", () => {
    expect(() => commandReport(TEXT_PANELS.coolerMaster, "x".repeat(2000))).toThrow();
  });
});

describe("parseReply", () => {
  it("takes the status as the second word of the first line", () => {
    expect(parseReply("1 200\r\nAckNumber=2\r\n\r\n{}", 1)).toBe(true);
    expect(parseReply("1 500\r\nAckNumber=2\r\n\r\n{}", 1)).toBe(false);
    expect(parseReply("1 200", 1)).toBe(true);
  });

  it("waits for the answer of this command when an earlier one comes first", () => {
    expect(parseReply("1 200\r\nAckNumber=1\r\n\r\n", 1)).toBeNull();
    expect(parseReply("1 200\r\nAckNumber=2\r\n\r\n", 1)).toBe(true);
    // A display that does not name an ack is taken at its word.
    expect(parseReply("1 200\r\n", 1)).toBe(true);
  });
});

describe("showsRealtimeDisplay", () => {
  it("reads the flag in both spellings", () => {
    expect(showsRealtimeDisplay('{"sn":"x","realtimeDisplay":1}')).toBe(true);
    expect(showsRealtimeDisplay('{"realtimeDisplay": true }')).toBe(true);
    expect(showsRealtimeDisplay('{"realtimeDisplay":0}')).toBe(false);
    expect(showsRealtimeDisplay("{}")).toBe(false);
  });
});

describe("pictureReports", () => {
  const jpeg2500 = Uint8Array.from({ length: 2500 }, (_, i) => i % 256);

  it("matches the bytes of the worked-out example for the last slice of a 2500-byte JPEG", () => {
    const [thermaltake] = pictureReports(TEXT_PANELS.thermaltake, jpeg2500, 0).slice(-1);
    expect([...thermaltake!.subarray(0, 9)]).toEqual([0x5c, 0x03, 0xfd, 0x00, 0x00, 0x03, 0x00, 0x02, 0x01]);
    const [coolerMaster] = pictureReports(TEXT_PANELS.coolerMaster, jpeg2500, 0).slice(-1);
    expect([...coolerMaster!.subarray(0, 9)]).toEqual([0x5c, 0x02, 0x08, 0x00, 0x00, 0x03, 0x00, 0x02, 0x01]);
    const [aigo] = pictureReports(TEXT_PANELS.aigo, jpeg2500, 0).slice(-1);
    expect([...aigo!.subarray(0, 9)]).toEqual([0x5c, 0x02, 0x09, 0x34, 0x00, 0x03, 0x00, 0x02, 0x01]);
  });

  it("sends a JPEG of exactly 2000 bytes in two slices, without an empty third one", () => {
    const jpeg = Uint8Array.from({ length: 2000 }, (_, i) => i % 256);
    for (const config of Object.values(TEXT_PANELS)) {
      const reports = pictureReports(config, jpeg, 5);
      expect(reports).toHaveLength(2);
      const piece = reports[1]!.subarray(config.pictureDataOffset, config.pictureDataOffset + 1000);
      expect(Array.from(piece.slice(0, 8))).toEqual([
        jpeg[1000],
        jpeg[1001],
        jpeg[1002],
        jpeg[1003],
        jpeg[1004],
        jpeg[1005],
        jpeg[1006],
        jpeg[1007],
      ]);
    }
  });

  it("zero-pads every report to its size, one slice each", () => {
    for (const config of Object.values(TEXT_PANELS)) {
      for (const report of pictureReports(config, jpeg2500, 0)) {
        expect(report.length).toBe(config.reportBytes);
      }
    }
    const [first, , last] = pictureReports(TEXT_PANELS.thermaltake, jpeg2500, 0);
    expect(first!.length).toBe(1024);
    expect(last!.subarray(24 + 500)).toEqual(Uint8Array.from({ length: 1024 - 24 - 500 }, () => 0));
  });

  it("counts the slices from 0", () => {
    const reports = pictureReports(TEXT_PANELS.coolerMaster, jpeg2500, 7);
    expect((reports[0]![6]! << 8) + reports[0]![7]!).toBe(0);
    expect((reports[1]![6]! << 8) + reports[1]![7]!).toBe(1);
    expect((reports[2]![6]! << 8) + reports[2]![7]!).toBe(2);
    expect(reports[0]![3]).toBe(7);
  });
});

describe("the details of the three displays", () => {
  it("keeps what differs between them", () => {
    expect(TEXT_PANELS.thermaltake).toMatchObject({ inches: "6", seqSteps: false, emptyBodyHeaders: true });
    expect(TEXT_PANELS.coolerMaster).toMatchObject({
      inches: "6",
      seqSteps: true,
      emptyBodyHeaders: false,
      makerSoftware: true,
    });
    expect(TEXT_PANELS.aigo).toMatchObject({
      inches: "9.2",
      discardStaleAnswers: true,
      toleratesAlreadyShowing: true,
    });
  });
});

describe("the limits of a frame", () => {
  it("names the length in two bytes, the highest first", () => {
    expect([...frameText("x".repeat(300)).subarray(1, 3)]).toEqual([0x01, 0x31]);
  });

  it("takes the longest text the length can name", () => {
    expect(() => frameText("x".repeat(0xffff - 5))).not.toThrow();
    expect(() => frameText("x".repeat(0xffff - 4))).toThrow();
  });

  it("takes a command that fills the report exactly", () => {
    const text = "x".repeat(TEXT_PANELS.coolerMaster.reportBytes - 5);
    expect(frameText(text)).toHaveLength(TEXT_PANELS.coolerMaster.reportBytes);
    expect(() => commandReport(TEXT_PANELS.coolerMaster, text)).not.toThrow();
  });

  it("does not note a text of exactly the limit", () => {
    const report = frameText("x".repeat(REPLY_TEXT_MAX));
    expect(unframeReport(report, REPLY_TEXT_MAX)).toMatchObject({ lengthWrong: false });
  });

  it.each(["a\x01b", "a\x02b"])("keeps the bytes 1 and 2 that no escape precedes (%j)", (text) => {
    expect(unframeReport(frameText(text), REPLY_TEXT_MAX)!.text).toBe(text);
  });

  it("keeps an escape byte that nothing it escapes follows", () => {
    const report = reportOf(0x5a, 0x00, 0x07, 0x5b, 0x41, 0x00, 0x5a);
    expect(unframeReport(report, REPLY_TEXT_MAX)!.text).toBe("[A");
  });
});

describe("parseReply with untidy answers", () => {
  it.each(["1\r\nx 200\r\n", "1\n200"])("takes the status from the first line only (%j)", (text) => {
    expect(parseReply(text, 1)).toBe(false);
  });

  it.each(["1 200\nAckNumber=1\n", "1 200\r\n  AckNumber=1"])(
    "finds the ack of another command in %j",
    (text) => {
      expect(parseReply(text, 1)).toBeNull();
    },
  );

  it.each([" 1 200", "1  200"])("is not put off by spaces (%j)", (text) => {
    expect(parseReply(text, 1)).toBe(true);
  });

  it("reads the flag behind a tab", () => {
    expect(showsRealtimeDisplay('{"realtimeDisplay":\t1}')).toBe(true);
  });
});

describe("a long picture of a text panel", () => {
  it("counts the slices beyond one byte", () => {
    const jpeg = new Uint8Array(256 * SLICE_BYTES + 1);
    const report = pictureReports(TEXT_PANELS.aigo, jpeg, 0)[256]!;
    expect([...report.subarray(4, 8)]).toEqual([1, 1, 1, 0]);
  });
});
