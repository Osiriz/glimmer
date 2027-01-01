import { describe, expect, it } from "vitest";
import {
  CORSAIR_INCHES,
  CORSAIR_MODELS,
  CORSAIR_REPORT_BYTES,
  CORSAIR_REPORT_ID,
  CORSAIR_SLICE_BYTES,
  corsairModelOf,
  corsairSlices,
  CORSAIR_VENDOR_ID,
} from "./corsairLcd";

/**
 * A JPEG of a known length, its bytes counting up.
 * @param length the length
 * @returns the bytes
 */
const jpegOf = (length: number) => Uint8Array.from({ length }, (_, i) => i % 256);

describe("the identity of the Corsair LCD caps", () => {
  it("is matched by vendor and product together, never by the vendor alone", () => {
    expect(corsairModelOf(0x1b1c, 0x0c39)).toBe(CORSAIR_MODELS[0]);
    expect(corsairModelOf(0x1b1c, 0x0c33)).toBe(CORSAIR_MODELS[1]);
    expect(corsairModelOf(0x1b1c, 0x0c4e)).toBe(CORSAIR_MODELS[2]);
    expect(corsairModelOf(0x1b1c, 0x0c43)).toBe(CORSAIR_MODELS[3]);
    expect(corsairModelOf(0x1b1c, 0x0c42)).toBe(CORSAIR_MODELS[4]);
    expect(corsairModelOf(0x1b1c, 0x0c55)).toBe(CORSAIR_MODELS[5]);
    expect(corsairModelOf(0x1b1c, 0x0c57)).toBe(CORSAIR_MODELS[6]);
    expect(corsairModelOf(0x1b1c, 0x0c37)).toBeUndefined();
    expect(corsairModelOf(0x1b1c, 0x0c40)).toBeUndefined();
    expect(corsairModelOf(0x1b1c, 0x0c53)).toBeUndefined();
    expect(corsairModelOf(0x1b1c, 0x0c5b)).toBeUndefined();
    expect(corsairModelOf(0x1b1c, 0x0c38)).toBeUndefined();
    // Corsair makes keyboards, mice and pumps: the vendor alone is never a display.
    expect(corsairModelOf(0x1b1c)).toBeUndefined();
    expect(corsairModelOf()).toBeUndefined();
    expect(CORSAIR_VENDOR_ID).toBe(0x1b1c);
  });
});

describe("corsairSlices", () => {
  // The bytes on the wire, with the report ID `02` in front of every report.
  it("matches the bytes of the worked-out example for a 2500-byte JPEG of the Elite cap", () => {
    const reports = corsairSlices(jpegOf(2500), CORSAIR_MODELS[0]!);
    expect(reports).toHaveLength(3);
    expect([CORSAIR_REPORT_ID, ...reports[0]!.subarray(0, 7)]).toEqual([
      0x02, 0x05, 0x40, 0x00, 0x00, 0x00, 0xf8, 0x03,
    ]);
    expect([CORSAIR_REPORT_ID, ...reports[1]!.subarray(0, 7)]).toEqual([
      0x02, 0x05, 0x40, 0x00, 0x01, 0x00, 0xf8, 0x03,
    ]);
    const last = reports[2]!;
    expect([CORSAIR_REPORT_ID, ...last.subarray(0, 7)]).toEqual([
      0x02, 0x05, 0x40, 0x01, 0x02, 0x00, 0xd4, 0x01,
    ]);
    // The piece follows, then zeros up to the 1023 bytes of the report.
    expect([...last.subarray(7, 7 + 468)]).toEqual([...jpegOf(2500).subarray(2032)]);
    expect(last.subarray(7 + 468)).toEqual(
      Uint8Array.from({ length: CORSAIR_REPORT_BYTES - 7 - 468 }, () => 0),
    );
    for (const report of reports) expect(report.length).toBe(CORSAIR_REPORT_BYTES);
  });

  it("marks the last slice also when it is full, without an empty one after it", () => {
    const reports = corsairSlices(jpegOf(2032), CORSAIR_MODELS[0]!);
    expect(reports).toHaveLength(2);
    expect([CORSAIR_REPORT_ID, ...reports[1]!.subarray(0, 7)]).toEqual([
      0x02, 0x05, 0x40, 0x01, 0x01, 0x00, 0xf8, 0x03,
    ]);
  });

  it("sends byte 2 of the iCUE LINK AIO LCD and of the Nautilus cap as its model says", () => {
    for (const [index, mode] of [
      [2, 0x01],
      [3, 0x01],
      [4, 0x00],
      [6, 0x00],
    ] as const) {
      const reports = corsairSlices(jpegOf(2032), CORSAIR_MODELS[index]!);
      expect([CORSAIR_REPORT_ID, ...reports[0]!.subarray(0, 3)]).toEqual([0x02, 0x05, mode, 0x00]);
      expect([CORSAIR_REPORT_ID, ...reports[1]!.subarray(0, 3)]).toEqual([0x02, 0x05, mode, 0x01]);
    }
  });

  it("numbers the slices from 0 and holds CORSAIR_SLICE_BYTES bytes of the JPEG each", () => {
    const jpeg = jpegOf(3 * CORSAIR_SLICE_BYTES + 1);
    const reports = corsairSlices(jpeg, CORSAIR_MODELS[6]!);
    expect(reports).toHaveLength(4);
    for (const [index, report] of reports.entries()) {
      expect(report[3]! + report[4]! * 256).toBe(index);
      const length = report[5]! + report[6]! * 256;
      expect(length).toBe(index === 3 ? 1 : CORSAIR_SLICE_BYTES);
      expect([...report.subarray(7, 7 + length)]).toEqual([
        ...jpeg.subarray(index * CORSAIR_SLICE_BYTES, (index + 1) * CORSAIR_SLICE_BYTES),
      ]);
    }
  });
});

describe("a long picture of the Corsair LCD caps", () => {
  it("numbers the slices beyond one byte", () => {
    const report = corsairSlices(new Uint8Array(257 * CORSAIR_SLICE_BYTES), CORSAIR_MODELS[0]!)[256]!;
    expect([report[3], report[4]]).toEqual([0, 1]);
  });

  it("is for a cap of 2.1 inches", () => {
    expect(CORSAIR_INCHES).toBe("2.1");
  });
});
