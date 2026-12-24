import { describe, expect, it } from "vitest";
import { portraitSizeOf, TURING_USB_MODELS, TURING_USB_VID, turingUsbModelOf } from "./turingUsbModels";

const ids = (flag: "prefersJpeg" | "silentPng") =>
  [...TURING_USB_MODELS].filter(([, model]) => model[flag]).map(([id]) => id);

describe("the flags of the models", () => {
  it("name the models that want JPEG and the one that never answers to a PNG", () => {
    expect(ids("prefersJpeg")).toEqual([0x0021, 0x0070, 0x0123]);
    expect(ids("silentPng")).toEqual([0x0123]);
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
    for (const left of [0x0005, 0xa018, 0x0126]) expect(TURING_USB_MODELS.has(left)).toBe(false);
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
    expect(turingUsbModelOf(0x1a86, 0x0088)).toBeUndefined();
    expect(turingUsbModelOf(TURING_USB_VID)).toBeUndefined();
  });
});
