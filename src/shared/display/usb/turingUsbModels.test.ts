import { describe, expect, it } from "vitest";
import { portraitSizeOf, TURING_USB_MODELS, TURING_USB_VID, turingUsbModelOf } from "./turingUsbModels";

/**
 * The models that have one flag.
 * @param flag the flag to look for
 * @returns their product IDs, in the order of the table
 */
const ids = (flag: "prefersJpeg" | "silentPng" | "lianLi" | "makerSoftware" | "round") =>
  [...TURING_USB_MODELS].filter(([, model]) => model[flag]).map(([id]) => id);

/**
 * The picture budget of one model.
 * @param id the product ID
 * @returns the budget, undefined when it takes the one of the manufacturer
 */
const limit = (id: number): number | undefined => TURING_USB_MODELS.get(id)?.maxPictureBytes;

describe("the flags of the models", () => {
  it("name the models that want JPEG and the one that never answers to a PNG", () => {
    expect(ids("prefersJpeg")).toEqual([0x0021, 0x0070, 0x0123]);
    expect(ids("silentPng")).toEqual([0x0123]);
  });

  it("name the products of Lian Li, their software note and their round panels", () => {
    expect(ids("lianLi")).toEqual([0xa034, 0xa088]);
    expect(ids("makerSoftware")).toEqual([0xa021, 0xa065, 0xa068, 0xa034]);
    expect(ids("round")).toEqual([0x0021, 0xa021, 0xb021, 0x0028, 0x0288, 0x0034, 0xb034]);
  });

  it("limits the pictures of the models that Lian Li names", () => {
    // The picture budget of the manufacturer for every model of the family, never verified against the live transfer.
    expect(TURING_USB_MODELS.size).toBeGreaterThan(0);
    for (const [, model] of TURING_USB_MODELS) {
      expect(model.maxPictureBytes ?? 950_000).toBeLessThanOrEqual(1_048_576);
    }
    expect(limit(0xa034)).toBe(153_600);
    expect(limit(0xa088)).toBe(512_000);
    // The one panel whose PNG layer is what it shows gets the budget Lian Li measured for it.
    expect(limit(0xa068)).toBe(1_048_576);
    // The shared rows keep the budget of the manufacturer (D137, decision of the maintainer).
    expect(limit(0xa021)).toBeUndefined();
    expect(limit(0xa065)).toBeUndefined();
    expect(limit(0xa092)).toBeUndefined();
  });
});

describe("the Turing USB displays", () => {
  it("counts a panel that is built in landscape in portrait, like every other", () => {
    expect(portraitSizeOf(TURING_USB_MODELS.get(0x0145)!)).toEqual({ width: 720, height: 2560 });
    expect(portraitSizeOf(TURING_USB_MODELS.get(0x0046)!)).toEqual({ width: 320, height: 960 });
  });

  it("has no display that is too small or too flat for a card", () => {
    for (const model of TURING_USB_MODELS.values()) {
      const { width, height } = portraitSizeOf(model);
      expect(width).toBeGreaterThanOrEqual(320);
      expect(width * height).toBeGreaterThanOrEqual(320 * 480);
    }
    for (const left of [0x0005, 0x0006, 0xa018, 0xa019, 0x0126]) {
      expect(TURING_USB_MODELS.has(left)).toBe(false);
    }
  });

  it("names a diagonal that fits the number of pixels", () => {
    for (const { inches, native } of TURING_USB_MODELS.values()) {
      const pixelsPerInch = Math.hypot(native.width, native.height) / Number(inches);
      expect(pixelsPerInch).toBeGreaterThan(150);
      expect(pixelsPerInch).toBeLessThan(450);
    }
  });

  it("are found by both USB IDs only", () => {
    expect(turingUsbModelOf(TURING_USB_VID, 0x0088)?.inches).toBe("8.8");
    expect(turingUsbModelOf(TURING_USB_VID, 0xa088)?.inches).toBe("8.8");
    expect(turingUsbModelOf(TURING_USB_VID, 0xa034)?.inches).toBe("3.4");
    expect(turingUsbModelOf(0x1a86, 0x0088)).toBeUndefined();
    expect(turingUsbModelOf(TURING_USB_VID)).toBeUndefined();
  });
});
