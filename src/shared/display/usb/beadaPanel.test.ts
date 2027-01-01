import { describe, expect, it } from "vitest";
import { FakeBeadaPanel } from "../../../testContracts/fakeBeadaPanel";
import {
  BEADA_MODELS,
  parsePanelInfo,
  statusMessage,
  streamFormat,
  streamTag,
  TAG_BYTES,
  TagType,
} from "./beadaPanel";

// The checksum at the end of a tag, in the order the specification prints it (high byte, low byte).
const checksum = (tag: Uint8Array) => [tag[269], tag[268]];

describe("streamTag", () => {
  // Tables 2-3 to 2-6 of the Panel-Link specification.
  it.each([
    ["a start without a format", TagType.START, "", [0xb2, 0x79]],
    ["an end", TagType.END, "", [0xb1, 0x79]],
    ["a stream of PNG files", TagType.START, "image/png", [0x3f, 0x72]],
    ["a stream of JPEG files", TagType.START, "image/jpeg", [0xd6, 0x79]],
    ["a stream of raw pictures", TagType.START, streamFormat({ width: 800, height: 480 }), [0x00, 0xdf]],
  ])("builds %s like the specification", (_name, type, format, sum) => {
    const tag = streamTag(type, format);
    expect(tag).toHaveLength(TAG_BYTES);
    expect(new TextDecoder().decode(tag.subarray(0, 10))).toBe("PANEL-LINK");
    expect([...tag.subarray(10, 12)]).toEqual([1, type]);
    expect(new TextDecoder().decode(tag.subarray(12, 268)).replace(/\0+$/, "")).toBe(format);
    expect(checksum(tag)).toEqual(sum);
  });
});

describe("the checksum of a tag", () => {
  it("adds the carry that the first fold leaves", () => {
    // Folding the sum of the words of this tag once gives more than 16 bits.
    expect(checksum(streamTag(TagType.START, "~~~3~"))).toEqual([0xff, 0xfe]);
  });
});

describe("statusMessage", () => {
  it("puts the fields where the specification has them", () => {
    const message = statusMessage(3, [60]);
    expect(new TextDecoder().decode(message.subarray(0, 11))).toBe("STATUS-LINK");
    // Version, type, reserved, sequence, length.
    expect([...message.subarray(11, 18)]).toEqual([1, 3, 0, 0, 0, 21, 0]);
    expect([...message.subarray(20)]).toEqual([60]);
    // The words "ST" "AT" "US" "-L" "IN" "K"+version, type, 0 and length add up to 0x1f1c7.
    const words = [0x5453, 0x5441, 0x5355, 0x4c2d, 0x4e49, 0x014b, 3, 0, 21];
    const sum = words.reduce((a, b) => a + b);
    const expected = 0xffff - ((sum & 0xffff) + (sum >> 16));
    expect(message[18]! + message[19]! * 256).toBe(expected);
  });

  it("does not count the payload in the checksum", () => {
    expect(statusMessage(3, [1]).subarray(0, 20)).toEqual(statusMessage(3, [99]).subarray(0, 20));
    expect(statusMessage(1)).toHaveLength(20);
  });
});

describe("parsePanelInfo", () => {
  it("reads size, version and backlight, also from inside a larger buffer", () => {
    const packet = new FakeBeadaPanel({
      width: 1280,
      height: 400,
      panelLinkVersion: 1,
      maxBrightness: 80,
    }).info();
    const expected = { native: { width: 1280, height: 400 }, legacy: true, maxBrightness: 80 };
    expect(parsePanelInfo(packet)).toEqual(expected);
    const buffer = new Uint8Array(200);
    buffer.set(packet, 7);
    expect(parsePanelInfo(buffer.subarray(7))).toEqual(expected);
    expect(parsePanelInfo(new FakeBeadaPanel().info())!.legacy).toBe(false);
  });

  it.each([
    [0, 100],
    [255, 100],
    [100, 100],
    [80, 80],
  ])("takes a highest backlight of %i for %i", (maxBrightness, expected) => {
    expect(parsePanelInfo(new FakeBeadaPanel({ maxBrightness }).info())!.maxBrightness).toBe(expected);
  });

  it("does not take anything else for the answer", () => {
    const good = new FakeBeadaPanel().info();
    const otherType = good.slice();
    otherType[12] = 5;
    const otherName = good.slice();
    otherName[10] = 0;
    for (const packet of [new Uint8Array(0), new Uint8Array(100), good.subarray(0, 99), otherType, otherName])
      expect(parsePanelInfo(packet)).toBeNull();
  });

  it.each([
    [160, 160, true],
    [462, 1920, true],
    [4096, 480, true],
    [158, 480, false],
    [480, 158, false],
    [4098, 480, false],
    [480, 4098, false],
    [801, 480, false],
    [0, 0, false],
  ])("believes a size of %i×%i: %s", (width, height, believed) => {
    expect(parsePanelInfo(new FakeBeadaPanel({ width, height }).info()) !== null).toBe(believed);
  });
});

describe("BEADA_MODELS", () => {
  it("holds the sizes of the models whose diagonal is known", () => {
    expect(
      BEADA_MODELS.map(({ names, inches, native }) => [names.join(" "), inches, native.width, native.height]),
    ).toEqual([
      ["3", "3.5", 480, 320],
      ["4", "4.3", 800, 480],
      ["5 5C 5P", "5", 800, 480],
      ["5S", "5", 854, 480],
      ["6 6P", "6.8", 1280, 480],
    ]);
  });
});
