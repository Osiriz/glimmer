import { describe, expect, it } from "vitest";
import * as z from "zod";
import golden from "./fixtures/rgb565-golden.json";
import { imageToRgb565LE } from "./rgb565";

/** The fixture written by scripts/gen-rgb565-golden.py from the Python reference. */
const GoldenSchema = z.object({
  cases: z
    .array(
      z.object({
        name: z.string(),
        why: z.string(),
        width: z.number().int().positive(),
        height: z.number().int().positive(),
        rgba: z.string().regex(/^(?:[0-9a-f]{2})+$/),
        rgb565le: z.string().regex(/^(?:[0-9a-f]{2})+$/),
      }),
    )
    .min(1),
});

const { cases } = GoldenSchema.parse(golden);

describe("RGB565 parity with the Python reference (image_to_RGB565, little endian)", () => {
  it.each(cases)("$name: $why", ({ width, height, rgba, rgb565le }) => {
    const data = new Uint8ClampedArray(Buffer.from(rgba, "hex"));
    expect(data.length).toBe(width * height * 4);

    const actual = Buffer.from(imageToRgb565LE({ data, width, height })).toString("hex");

    expect(actual).toBe(rgb565le);
  });
});
