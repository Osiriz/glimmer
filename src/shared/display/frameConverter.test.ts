import { describe, expect, it } from "vitest";
import { createFrameConverter } from "./frameConverter";

const colours = Uint8ClampedArray.of(255, 0, 0, 255, 0, 0, 255, 255);
const image = { data: colours, width: 2, height: 1 };

describe("createFrameConverter", () => {
  it("packs a picture into RGB565 for a panel that takes it", () => {
    const frame = createFrameConverter("rgb565", 2).convert(image);
    expect([...new Uint16Array(frame.buffer, frame.byteOffset, 2)]).toEqual([0xf800, 0x001f]);
  });

  it("hands RGBA on as it is, without a copy", () => {
    const frame = createFrameConverter("rgba", 2).convert(image);
    expect([...frame]).toEqual([...colours]);
    expect(frame.buffer).toBe(colours.buffer);
  });

  it("moves RGBA that does not start at a whole pixel, which the diff could not read", () => {
    const shifted = new Uint8ClampedArray(9);
    shifted.set(colours, 1);
    const frame = createFrameConverter("rgba", 2).convert({ ...image, data: shifted.subarray(1) });
    expect(frame.byteOffset % 4).toBe(0);
    expect([...frame]).toEqual([...colours]);
  });
});

describe("a frame that already starts on a 32-bit boundary", () => {
  it("is taken as it is, without a copy", () => {
    const data = new Uint8ClampedArray(new ArrayBuffer(20), 4, 16);
    const converter = createFrameConverter("rgba", 2);
    expect(converter.convert({ data, width: 2, height: 2 }).buffer).toBe(data.buffer);
  });
});
