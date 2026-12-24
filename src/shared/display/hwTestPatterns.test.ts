import { describe, expect, it } from "vitest";
import { buildHwTestSteps, hwTestChangeRects, referenceFrame, rgb565ToRgba } from "./hwTestPatterns";
import { PixelDiff } from "./pixelDiff";
import { Rgb565Buffer } from "./rgb565";

const SIZES = [
  { w: 320, h: 480 },
  { w: 480, h: 320 },
];

describe("referenceFrame", () => {
  it("draws the border, the diagonals, the grid and a black background", () => {
    const w = 320;
    const h = 480;
    const frame = referenceFrame(w, h);
    expect(frame).toHaveLength(w * h);
    const at = (x: number, y: number): number => frame[y * w + x]!;
    for (const [x, y] of [
      [0, 10],
      [w - 1, 10],
      [10, 0],
      [10, h - 1],
    ] as const) {
      expect(at(x, y)).toBe(0xffff);
    }
    expect(at(32, 32)).toBe(0xffff); // x - y on the diagonal lattice
    expect(at(40, 24)).toBe(0xffff); // x + y on the diagonal lattice
    expect(at(48, 5)).toBe(0x4208); // grid column
    expect(at(5, 48)).toBe(0x4208); // grid row
    expect(at(5, 7)).toBe(0x0000);
  });
});

describe("hwTestChangeRects", () => {
  it.each(SIZES)("fits inside $w x $h", ({ w, h }) => {
    for (const r of hwTestChangeRects(w, h)) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(w);
      expect(r.y + r.h).toBeLessThanOrEqual(h);
    }
  });
});

describe("buildHwTestSteps", () => {
  it.each(SIZES)("builds steps with unique ids and full-size frames for $w x $h", ({ w, h }) => {
    const steps = buildHwTestSteps(w, h);
    expect(new Set(steps.map((s) => s.id)).size).toBe(steps.length);
    expect(steps[0]!.frames).toHaveLength(0);
    expect(steps.filter((s) => s.optional).map((s) => s.id)).toEqual(["undrained", "unaligned"]);
    for (const step of steps) for (const frame of step.frames) expect(frame.byteLength).toBe(w * h * 2);
  });

  it("changes the reference only inside the change rectangles", () => {
    const w = 320;
    const h = 480;
    const reference = referenceFrame(w, h);
    const changed = new Uint16Array(buildHwTestSteps(w, h).find((s) => s.id === "bands")!.frames[0]!.buffer);
    const inside = new Uint8Array(w * h);
    for (const r of hwTestChangeRects(w, h)) {
      for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) inside[y * w + x] = 1;
    }
    let differing = 0;
    for (let i = 0; i < w * h; i++) {
      if (changed[i] !== reference[i]) {
        differing++;
        expect(inside[i]).toBe(1);
      }
    }
    expect(differing).toBeGreaterThan(0);
  });

  it.each(SIZES)(
    "every step stays a region update and its last frame is reproduced ($w x $h)",
    ({ w, h }) => {
      for (const step of buildHwTestSteps(w, h)) {
        const lastFull = step.fullFrames.at(-1);
        const device = lastFull ? new Uint16Array(lastFull.buffer.slice(0)) : referenceFrame(w, h);
        const diff = new PixelDiff(w, h, {
          merge: step.merge,
          alignment: step.alignment,
        });
        diff.synchronize(new Uint8Array(device.buffer.slice(0)));
        for (const frame of step.frames) {
          for (const command of diff.update(frame)) {
            expect(command.type).toBe("region");
            if (command.type !== "region") continue;
            for (const r of command.rects) {
              const src = new Uint16Array(r.pixels.buffer, r.pixels.byteOffset, r.w * r.h);
              for (let j = 0; j < r.h; j++)
                for (let i = 0; i < r.w; i++) device[(r.y + j) * w + r.x + i] = src[j * r.w + i]!;
            }
          }
        }
        const last = step.frames.at(-1);
        if (last) expect(device).toEqual(new Uint16Array(last.buffer.slice(0)));
      }
    },
  );
});

describe("full-frame steps", () => {
  it("alternate between two references that differ everywhere except where both draw lines and end on the reference", () => {
    const w = 320;
    const h = 480;
    const reference = referenceFrame(w, h);
    const alternate = referenceFrame(w, h, true);
    let same = 0;
    for (let i = 0; i < w * h; i++) if (alternate[i] === reference[i]) same++;
    expect(same).toBe(0);
    for (const id of ["full", "undrained"]) {
      const step = buildHwTestSteps(w, h).find((s) => s.id === id)!;
      expect(step.fullFrames.length).toBeGreaterThanOrEqual(2);
      expect(new Uint16Array(step.fullFrames.at(-1)!.buffer)).toEqual(reference);
      expect(new Uint16Array(step.fullFrames[0]!.buffer)).toEqual(alternate);
    }
  });
});

describe("timing and negative control", () => {
  it("the timing step sends one full frame without the reference and asks for the paint time", () => {
    const step = buildHwTestSteps(320, 480).find((s) => s.id === "timing")!;
    expect(step).toMatchObject({ skipReference: true, measurePaint: true });
    expect(step.fullFrames).toHaveLength(1);
  });

  it("only the negative control writes undrained, with the frames of the full step", () => {
    const steps = buildHwTestSteps(320, 480);
    const byId = (id: string) => steps.find((s) => s.id === id)!;
    expect(steps.filter((s) => s.undrained).map((s) => s.id)).toEqual(["undrained"]);
    expect(byId("undrained").fullFrames).toEqual(byId("full").fullFrames);
    expect(byId("undrained").frames).toEqual(byId("full").frames);
  });
});

describe("rgb565ToRgba", () => {
  it("expands to opaque RGBA that converts back to the same RGB565 values", () => {
    const values = new Uint16Array([0x0000, 0xffff, 0xf800, 0x07e0, 0x001f, 0x4208, 0x1802]);
    const rgba = new Uint8ClampedArray(values.length * 4);
    rgb565ToRgba(new Uint8Array(values.buffer), rgba);
    expect(rgba[3]).toBe(255);
    expect(rgba.slice(4, 8)).toEqual(new Uint8ClampedArray([255, 255, 255, 255]));
    const back = new Rgb565Buffer(values.length).convert({ data: rgba, width: values.length, height: 1 });
    expect(new Uint16Array(back.buffer)).toEqual(values);
  });
});

/**
 * Compare two RGB565 byte buffers without printing them on a failure.
 * @param a the first buffer
 * @param b the second buffer
 * @returns true when both hold the same bytes
 */
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(
    Buffer.from(b.buffer, b.byteOffset, b.byteLength),
  );
}

/**
 * Collect the pixel indexes at which two frames differ.
 * @param a the first frame as bytes
 * @param b the second frame as bytes
 * @returns the indexes of the differing pixels
 */
function differingPixels(a: Uint8Array, b: Uint8Array): number[] {
  const pa = new Uint16Array(a.buffer, a.byteOffset, a.byteLength / 2);
  const pb = new Uint16Array(b.buffer, b.byteOffset, b.byteLength / 2);
  const out: number[] = [];
  for (let i = 0; i < pa.length; i++) if (pa[i] !== pb[i]) out.push(i);
  return out;
}

describe("lattice diagonals", () => {
  it("draws the diagonal that falls with x - y as well as the one that rises with x + y", () => {
    const w = 320;
    const frame = referenceFrame(w, 480);
    expect(frame[18 * w + 50]).toBe(0xffff); // x - y = 32, x + y = 68
    expect(frame[50 * w + 18]).toBe(0xffff); // x - y = -32, x + y = 68
    expect(frame[18 * w + 51]).toBe(0x0000); // on neither diagonal
  });
});

describe("step options", () => {
  it("lists the transfer options of every step", () => {
    const steps = buildHwTestSteps(320, 480);
    expect(steps.map((s) => [s.id, s.merge, s.alignment])).toEqual([
      ["reference", "tiles", 8],
      ["timing", "tiles", 8],
      ["full", "tiles", 8],
      ["tiles", "tiles", 8],
      ["bands", "bands", 8],
      ["stress", "tiles", 8],
      ["undrained", "tiles", 8],
      ["unaligned", "tiles", 1],
    ]);
  });

  it("sends one change frame in the tiles, bands and unaligned steps", () => {
    const steps = buildHwTestSteps(320, 480);
    for (const id of ["tiles", "bands", "unaligned"]) {
      expect(steps.find((s) => s.id === id)!.frames.length).toBe(1);
    }
  });

  it("the full and negative control steps end with a small marker update at the first change rectangle", () => {
    const w = 320;
    const h = 480;
    const reference = new Uint8Array(referenceFrame(w, h).buffer);
    const [first] = hwTestChangeRects(w, h);
    for (const id of ["full", "undrained"]) {
      const step = buildHwTestSteps(w, h).find((s) => s.id === id)!;
      expect(step.frames.length).toBe(1);
      const differing = differingPixels(reference, step.frames[0]!);
      expect(differing.length).toBeGreaterThan(0);
      for (const i of differing) {
        const x = i % w;
        const y = Math.floor(i / w);
        expect(x >= first!.x && x < first!.x + first!.w && y >= first!.y && y < first!.y + first!.h).toBe(
          true,
        );
      }
    }
  });
});

describe("stress step", () => {
  it("paints every rectangle alone, then all of them in cyan, then in green", () => {
    const w = 320;
    const h = 480;
    const rects = hwTestChangeRects(w, h);
    const steps = buildHwTestSteps(w, h);
    const frames = steps.find((s) => s.id === "stress")!.frames;
    expect(frames.length).toBe(rects.length + 2);
    // The last frame is the same all-green result as the single update of the tiles step.
    expect(sameBytes(frames.at(-1)!, steps.find((s) => s.id === "tiles")!.frames[0]!)).toBe(true);
    // Each of the first frames changes the one rectangle added to it and nothing else.
    let previous = new Uint8Array(referenceFrame(w, h).buffer);
    for (const [index, rect] of rects.entries()) {
      const differing = differingPixels(previous, frames[index]!);
      expect(differing.length).toBeGreaterThan(0);
      for (const i of differing) {
        const x = i % w;
        const y = Math.floor(i / w);
        expect(x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h).toBe(true);
      }
      previous = frames[index]!;
    }
    // The cyan frame and the green frame both repaint the rectangles, in different colours.
    expect(differingPixels(frames[rects.length - 1]!, frames[rects.length]!).length).toBeGreaterThan(0);
    expect(differingPixels(frames[rects.length]!, frames[rects.length + 1]!).length).toBeGreaterThan(0);
  });
});

describe("what the steps tell the person", () => {
  it.each(SIZES)("gives every step a title and a check of its own for $w x $h", ({ w, h }) => {
    const steps = buildHwTestSteps(w, h);
    for (const step of steps) {
      expect(step.title.trim(), step.id).not.toBe("");
      expect(step.check.trim(), step.id).not.toBe("");
    }
    expect(new Set(steps.map((step) => step.title)).size).toBe(steps.length);
  });

  it("names the number of updates in the title of the stress step", () => {
    const stress = buildHwTestSteps(320, 480).find((step) => step.id === "stress")!;
    expect(stress.title).toContain(String(stress.frames.length));
  });

  it("paints the cyan update of the stress step with the cyan lattice", () => {
    const w = 320;
    const h = 480;
    const rects = hwTestChangeRects(w, h);
    const frame = buildHwTestSteps(w, h).find((step) => step.id === "stress")!.frames[rects.length]!;
    const pixel = (x: number, y: number) =>
      new DataView(frame.buffer, frame.byteOffset, frame.byteLength).getUint16((y * w + x) * 2, true);
    // Inside the first rectangle: a diagonal line, a grid line and the background.
    expect(pixel(20, 76)).toBe(0x07ff);
    expect(pixel(16, 64)).toBe(0x0208);
    expect(pixel(17, 65)).toBe(0x1802);
  });
});

describe("rgb565ToRgba extent", () => {
  it("writes only as many pixels as the input holds", () => {
    const out = new Uint8ClampedArray(8);
    rgb565ToRgba(new Uint8Array(new Uint16Array([0xffff]).buffer), out);
    expect(Array.from(out)).toEqual([255, 255, 255, 255, 0, 0, 0, 0]);
  });
});
