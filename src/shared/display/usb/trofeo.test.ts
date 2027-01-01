import { describe, expect, it } from "vitest";
import { hasTrofeoMagic, initBlock, parseReply, TROFEO_INCHES, TROFEO_KEY } from "./trofeo";

/**
 * A reply of code 128 and variant 1.
 * @param length how long the report is
 * @returns the bytes
 */
function reply(length = 512): Uint8Array {
  const report = new Uint8Array(Math.max(length, 13));
  report.set([0xda, 0xdb, 0xdc, 0xdd, 1, 128]);
  report[12] = 1;
  return report.subarray(0, length);
}

describe("the packets of the Trofeo Vision", () => {
  it("knows the display by its USB IDs and its diagonal", () => {
    expect(TROFEO_KEY).toBe("0416:5302");
    expect(TROFEO_INCHES).toBe("6.86");
  });

  it("takes only the four magic bytes together", () => {
    expect(hasTrofeoMagic(initBlock())).toBe(true);
    expect(hasTrofeoMagic(Uint8Array.of(0xda, 0, 0, 0))).toBe(false);
    expect(hasTrofeoMagic(new Uint8Array(0))).toBe(false);
  });

  it("reads code and variant of a reply of at least 13 bytes", () => {
    expect(parseReply(reply())).toEqual({ code: 128, variant: 1 });
    expect(parseReply(reply(13))).toEqual({ code: 128, variant: 1 });
    expect(parseReply(reply(12))).toBeNull();
    const noMagic = reply();
    noMagic[0] = 0;
    expect(parseReply(noMagic)).toBeNull();
    const noReply = reply();
    noReply[12] = 2;
    expect(parseReply(noReply)).toBeNull();
  });
});
