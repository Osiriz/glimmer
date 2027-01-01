import { describe, expect, it } from "vitest";
import { MAX_TILE_REGIONS, PixelDiff } from "./pixelDiff";
import type { DrawCommand, DrawRect } from "./pixelDiff";

const W = 320;
const H = 480;
const N = W * H;

function frameFromGlyph(fill: number): Uint8Array {
  const u16 = new Uint16Array(N);
  for (let i = 0; i < N; i++) u16[i] = fill;
  return new Uint8Array(u16.buffer);
}

function patchRect(rgb565: Uint8Array, x: number, y: number, w: number, h: number, value: number): void {
  const u16 = new Uint16Array(rgb565.buffer, rgb565.byteOffset, N);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) u16[(y + j) * W + (x + i)] = value;
}

describe("PixelDiff", () => {
  it("invalidate() makes the next update a full frame again", () => {
    const d = new PixelDiff(W, H);
    d.update(frameFromGlyph(0x0000));
    expect(d.update(frameFromGlyph(0x0000))).toHaveLength(0);
    d.invalidate();
    const cmds = d.update(frameFromGlyph(0x0000));
    expect(cmds).toHaveLength(1);
    expect(cmds[0]!.type).toBe("full");
  });

  it("sends a full frame on the first update (device state unknown)", () => {
    const d = new PixelDiff(W, H);
    const cmds = d.update(frameFromGlyph(0x0000));
    expect(cmds).toHaveLength(1);
    expect(cmds[0]!.type).toBe("full");
  });

  it("a small change after a synchronized baseline is a single 8-aligned region", () => {
    const a = frameFromGlyph(0x0000);
    const b2 = frameFromGlyph(0x0000);
    patchRect(b2, 40, 40, 60, 20, 0xffff);

    const synced = new PixelDiff(W, H);
    synced.synchronize(a);
    const cmds = synced.update(b2);
    expect(cmds).toHaveLength(1);
    const cmd = cmds[0]!;
    expect(cmd.type).toBe("region");
    if (cmd.type !== "region") return;
    const rects = cmd.rects;
    expect(rects).toHaveLength(1);
    const r = rects[0]!;
    expect(r.x % 8).toBe(0);
    expect(r.w % 8).toBe(0);
    expect(r.x).toBeLessThanOrEqual(40);
    expect(r.x + r.w).toBeGreaterThanOrEqual(40 + 60);
    expect(r.pixels.length).toBe(r.w * r.h * 2);
  });

  it("an unchanged frame produces no transfer", () => {
    const d = new PixelDiff(W, H);
    const b2 = frameFromGlyph(0x0000);
    patchRect(b2, 40, 40, 60, 20, 0xffff);
    d.update(frameFromGlyph(0x0000));
    d.update(b2);
    expect(d.update(b2)).toHaveLength(0);
  });

  it("a subsequent small change stays a region update", () => {
    const d = new PixelDiff(W, H);
    d.update(frameFromGlyph(0x0000));
    const b3 = frameFromGlyph(0x0000);
    patchRect(b3, 120, 90, 16, 16, 0x07e0);
    const cmds = d.update(b3);
    expect(cmds).toHaveLength(1);
    expect(cmds[0]!.type).toBe("region");
  });

  it("falls back to a full frame for full-screen changes", () => {
    const d = new PixelDiff(W, H);
    d.update(frameFromGlyph(0x0000));
    const c = frameFromGlyph(0x2222);
    const cmds = d.update(c);
    expect(cmds).toHaveLength(1);
    expect(cmds[0]!.type).toBe("full");
  });

  it("keeps a large change a region while it costs fewer bytes than the frame (D87)", () => {
    const d = new PixelDiff(W, H, { merge: "tiles" });
    d.update(frameFromGlyph(0x0000));
    const changed = frameFromGlyph(0x0000);
    patchRect(changed, 0, 0, W, H - 8, 0xffff);
    expect(d.update(changed)).toMatchObject([{ type: "region", rects: [{ x: 0, y: 0, w: W, h: H - 8 }] }]);
  });

  it("synchronize throws on a wrong-size baseline frame", () => {
    const d = new PixelDiff(W, H);
    expect(() => d.synchronize(new Uint8Array(4))).toThrow(/Expected a frame of .* bytes/);
  });

  it("diffs odd-width frames on the per-pixel slow path", () => {
    const width = 3;
    const height = 2;
    const n = width * height;
    const base = new Uint8Array(new Uint16Array(n).buffer);
    const d = new PixelDiff(width, height, { alignment: 1 });
    d.update(base); // first update: full frame (fast path not triggered by width)
    expect(d.update(base)).toHaveLength(0);

    const changed = new Uint8Array(new Uint16Array(n).buffer);
    const u16 = new Uint16Array(changed.buffer, changed.byteOffset, n);
    u16[1] = 0xffff; // change one pixel -> slow path diff
    const cmds = d.update(changed);
    expect(cmds).toHaveLength(1);
    expect(cmds[0]!.type).toBe("region");
    // The region covers the changed row; alignment is disabled so 1 pixel stays 1.
    const rect = (cmds[0] as { type: "region"; rects: Array<{ x: number; y: number; w: number; h: number }> })
      .rects[0]!;
    expect(rect).toMatchObject({ x: 1, y: 0, w: 1, h: 1 });
  });

  it("fast path diffs even-position pixels only", () => {
    const d = new PixelDiff(W, H);
    d.update(frameFromGlyph(0x0000));
    const changed = frameFromGlyph(0x0000);
    // Change only even (low) 16-bit halves: pixel x=2 in row 0.
    const u16 = new Uint16Array(changed.buffer, changed.byteOffset, N);
    u16[0 * W + 2] = 0x7e0;
    const cmds = d.update(changed);
    expect(cmds[0]!.type).toBe("region");
  });

  it("fast path diffs odd-position pixels only", () => {
    const d = new PixelDiff(W, H);
    d.update(frameFromGlyph(0x0000));
    const changed = frameFromGlyph(0x0000);
    // Change only odd (high) 16-bit halves: pixel x=3 in row 0.
    const u16 = new Uint16Array(changed.buffer, changed.byteOffset, N);
    u16[0 * W + 3] = 0x7e0;
    const cmds = d.update(changed);
    expect(cmds[0]!.type).toBe("region");
  });

  it("slow path extends an existing row span", () => {
    const width = 3;
    const height = 2;
    const n = width * height;
    const base = new Uint8Array(new Uint16Array(n).buffer);
    const d = new PixelDiff(width, height, { alignment: 1 });
    d.update(base);
    const changed = new Uint8Array(new Uint16Array(n).buffer);
    const u16 = new Uint16Array(changed.buffer, changed.byteOffset, n);
    u16[0] = 0xffff; // x=0 sets the span start
    u16[2] = 0xffff; // x=2 extends the existing span (rowMinX already set)
    const cmds = d.update(changed);
    expect(cmds).toHaveLength(1);
    const rect = (cmds[0] as { type: "region"; rects: Array<{ x: number; y: number; w: number; h: number }> })
      .rects[0]!;
    expect(rect).toMatchObject({ x: 0, y: 0, w: 3, h: 1 });
  });
});

/** Apply draw commands to a copy of the device content, the way the panel would.
 *  @param device the believed panel content (modified in place)
 *  @param width frame width
 *  @param commands the commands returned by update()
 *  @returns the rectangles that were applied */
function applyCommands(device: Uint16Array, width: number, commands: DrawCommand[]): DrawRect[] {
  const rects = commands.flatMap((c) => (c.type === "full" ? [c.rectangle] : c.rects));
  for (const r of rects) {
    const src = new Uint16Array(r.pixels.buffer, r.pixels.byteOffset, r.w * r.h);
    for (let j = 0; j < r.h; j++)
      for (let i = 0; i < r.w; i++) device[(r.y + j) * width + r.x + i] = src[j * r.w + i]!;
  }
  return rects;
}

function regionRects(commands: DrawCommand[]): DrawRect[] {
  expect(commands).toHaveLength(1);
  const cmd = commands[0]!;
  if (cmd.type !== "region") throw new Error("expected a region command");
  return cmd.rects;
}

function overlaps(a: DrawRect, b: DrawRect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function syncedTiles(width = W, height = H, alignment?: number): PixelDiff {
  const d = new PixelDiff(
    width,
    height,
    alignment === undefined ? { merge: "tiles" } : { merge: "tiles", alignment },
  );
  d.synchronize(new Uint8Array(width * height * 2));
  return d;
}

describe("PixelDiff tiles merge", () => {
  it("splits changes far apart in the same rows into separate rectangles", () => {
    const next = frameFromGlyph(0);
    patchRect(next, 16, 100, 60, 24, 0xffff);
    patchRect(next, 244, 100, 60, 24, 0xffff);
    const rects = regionRects(syncedTiles().update(next));
    expect(rects.map(({ x, y, w, h }) => ({ x, y, w, h }))).toEqual([
      { x: 16, y: 100, w: 64, h: 24 },
      { x: 240, y: 100, w: 64, h: 24 },
    ]);
    // The default (bands) sends one band across both changes.
    const bands = new PixelDiff(W, H);
    bands.synchronize(frameFromGlyph(0));
    expect(regionRects(bands.update(next))).toHaveLength(1);
  });

  it("joins identical runs across tile rows and trims to the changed rows", () => {
    const next = frameFromGlyph(0);
    patchRect(next, 40, 4, 16, 24, 0xffff); // tile rows 0..3, rows 4..27
    const rects = regionRects(syncedTiles().update(next));
    expect(rects.map(({ x, y, w, h }) => ({ x, y, w, h }))).toEqual([{ x: 40, y: 4, w: 16, h: 24 }]);
  });

  it("keeps a run that reaches the right edge distinct from one starting at the next tile", () => {
    const next = frameFromGlyph(0);
    const u16 = new Uint16Array(next.buffer);
    u16[0 * W + W - 1] = 0xffff; // last tile column, tile row 0
    u16[8 * W + 0] = 0xffff; // first tile column, tile row 1
    const rects = regionRects(syncedTiles().update(next));
    expect(rects.map(({ x, y, w, h }) => ({ x, y, w, h }))).toEqual([
      { x: W - 8, y: 0, w: 8, h: 1 },
      { x: 0, y: 8, w: 8, h: 1 },
    ]);
  });

  it("clamps the last tile column and tile row to the frame", () => {
    const width = 20;
    const height = 10;
    const next = new Uint16Array(width * height);
    next[9 * width + 19] = 0xffff;
    const rects = regionRects(syncedTiles(width, height).update(new Uint8Array(next.buffer)));
    expect(rects.map(({ x, y, w, h }) => ({ x, y, w, h }))).toEqual([{ x: 16, y: 9, w: 4, h: 1 }]);
  });

  it("falls back to bands when the tiles would exceed MAX_TILE_REGIONS", () => {
    const next = frameFromGlyph(0);
    const u16 = new Uint16Array(next.buffer);
    const count = MAX_TILE_REGIONS + 1;
    for (let i = 0; i < count; i++) u16[Math.floor(i / 20) * 16 * W + (i % 20) * 16] = 0xffff;
    const rects = regionRects(syncedTiles().update(next));
    expect(rects.length).toBeLessThanOrEqual(Math.ceil(count / 20));
  });

  it("reproduces the desired frame exactly with disjoint aligned rectangles (seeded random changes)", () => {
    let seed = 12345;
    const random = (n: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    for (const alignment of [8, 1]) {
      const d = syncedTiles(W, H, alignment);
      const device = new Uint16Array(N);
      const next = new Uint16Array(N);
      for (let round = 0; round < 30; round++) {
        for (let k = 0; k < 1 + random(6); k++) {
          const w = 1 + random(40);
          const h = 1 + random(30);
          const x = random(W - w + 1);
          const y = random(H - h + 1);
          const value = random(0x10000);
          for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) next[(y + j) * W + x + i] = value;
        }
        const rects = applyCommands(device, W, d.update(new Uint8Array(next.slice().buffer)));
        expect(device).toEqual(next);
        for (const [i, r] of rects.entries()) {
          expect(r.x % alignment).toBe(0);
          expect(r.x + r.w === W || r.w % alignment === 0).toBe(true);
          expect(r.x + r.w).toBeLessThanOrEqual(W);
          expect(r.y + r.h).toBeLessThanOrEqual(H);
          for (const other of rects.slice(i + 1)) expect(overlaps(r, other)).toBe(false);
        }
      }
    }
  });
});

/** Build an RGB565 frame (as bytes) from a pixel list of a small frame.
 *  @param width frame width
 *  @param height frame height
 *  @param changed pixels to set to a non-zero value, as `[x, y]` pairs
 *  @returns the frame bytes */
function smallFrame(width: number, height: number, changed: Array<[number, number]>): Uint8Array {
  const pixels = new Uint16Array(width * height);
  for (const [x, y] of changed) pixels[y * width + x] = 0xffff;
  return new Uint8Array(pixels.buffer);
}

/** Return the rectangles of a region command without the pixel data.
 *  @param commands the commands returned by update()
 *  @returns the plain rectangles */
function plainRects(commands: DrawCommand[]): Array<{ x: number; y: number; w: number; h: number }> {
  return regionRects(commands).map(({ x, y, w, h }) => ({ x, y, w, h }));
}

describe("PixelDiff exact spans and decisions", () => {
  it("reports exactly the changed pixel when the first column changes (span start and end)", () => {
    const d = new PixelDiff(8, 4, { alignment: 1 });
    d.synchronize(smallFrame(8, 4, []));
    expect(plainRects(d.update(smallFrame(8, 4, [[0, 0]])))).toEqual([{ x: 0, y: 0, w: 1, h: 1 }]);
  });

  it("reports a change in only the odd (high) pixel of a word at that pixel", () => {
    const d = new PixelDiff(8, 4, { alignment: 1 });
    d.synchronize(smallFrame(8, 4, []));
    expect(plainRects(d.update(smallFrame(8, 4, [[3, 1]])))).toEqual([{ x: 3, y: 1, w: 1, h: 1 }]);
  });

  it("reports a change in only the even (low) pixel of a word at that pixel", () => {
    const d = new PixelDiff(8, 4, { alignment: 1 });
    d.synchronize(smallFrame(8, 4, []));
    expect(plainRects(d.update(smallFrame(8, 4, [[2, 1]])))).toEqual([{ x: 2, y: 1, w: 1, h: 1 }]);
  });

  it("does not leak a change at the start of a row into the row above (fast path)", () => {
    const d = new PixelDiff(8, 4, { alignment: 1 });
    d.synchronize(smallFrame(8, 4, []));
    expect(plainRects(d.update(smallFrame(8, 4, [[0, 1]])))).toEqual([{ x: 0, y: 1, w: 1, h: 1 }]);
  });

  it("finds changes in later rows of an odd-width frame without leaking into the row above (slow path)", () => {
    const d = new PixelDiff(3, 4, { alignment: 1 });
    d.synchronize(smallFrame(3, 4, []));
    expect(plainRects(d.update(smallFrame(3, 4, [[0, 1]])))).toEqual([{ x: 0, y: 1, w: 1, h: 1 }]);
    expect(
      plainRects(
        d.update(
          smallFrame(3, 4, [
            [0, 1],
            [2, 3],
          ]),
        ),
      ),
    ).toEqual([{ x: 2, y: 3, w: 1, h: 1 }]);
  });

  it("clamps the aligned band to the right edge of a frame that is not a multiple of the alignment", () => {
    const d = new PixelDiff(20, 4);
    d.synchronize(smallFrame(20, 4, []));
    expect(plainRects(d.update(smallFrame(20, 4, [[19, 0]])))).toEqual([{ x: 16, y: 0, w: 4, h: 1 }]);
  });

  it("aligns a band outwards to the next multiple of the alignment, not further", () => {
    const next = frameFromGlyph(0);
    patchRect(next, 40, 40, 60, 20, 0xffff);
    const d = new PixelDiff(W, H);
    d.synchronize(frameFromGlyph(0));
    expect(plainRects(d.update(next))).toEqual([{ x: 40, y: 40, w: 64, h: 20 }]);
  });

  it("commits a full frame to the baseline so the same frame afterwards is no change", () => {
    const d = new PixelDiff(W, H);
    expect(d.update(frameFromGlyph(0x2222))[0]!.type).toBe("full");
    expect(d.update(frameFromGlyph(0x2222)).length).toBe(0);
  });

  it("switches to a full frame when the regions cost exactly as many bytes as the frame", () => {
    // 3 x 6 frame, bands of 2, 1 and 1 rows (3 px wide): 3 headers + 12 px = 42 bytes = a full frame.
    const d = new PixelDiff(3, 6, { alignment: 1 });
    d.synchronize(smallFrame(3, 6, []));
    const rows = [0, 1, 3, 5];
    const next = smallFrame(
      3,
      6,
      rows.flatMap((y) => [
        [0, y],
        [1, y],
        [2, y],
      ]) as Array<[number, number]>,
    );
    expect(d.update(next)[0]!.type).toBe("full");
  });

  it("keeps regions when they cost less than a full frame", () => {
    const d = new PixelDiff(3, 6, { alignment: 1 });
    d.synchronize(smallFrame(3, 6, []));
    expect(d.update(smallFrame(3, 6, [[1, 0]]))[0]!.type).toBe("region");
  });
});

describe("PixelDiff tiles merge, exact limits and state", () => {
  it("keeps the tile rectangles when there are exactly MAX_TILE_REGIONS of them", () => {
    const next = frameFromGlyph(0);
    const u16 = new Uint16Array(next.buffer);
    for (let i = 0; i < MAX_TILE_REGIONS; i++) u16[Math.floor(i / 20) * 16 * W + (i % 20) * 16] = 0xffff;
    const rects = regionRects(syncedTiles().update(next));
    expect(rects.length).toBe(MAX_TILE_REGIONS);
  });

  it("forgets the tiles of the previous update", () => {
    const d = syncedTiles();
    const first = frameFromGlyph(0);
    patchRect(first, 16, 100, 16, 16, 0xffff);
    expect(regionRects(d.update(first)).length).toBe(1);
    const second = new Uint8Array(first);
    // Two places, so that tiles are cheaper than one band; a third one would be left over from the first update.
    patchRect(second, 200, 200, 16, 16, 0xffff);
    patchRect(second, 16, 200, 16, 16, 0xffff);
    expect(plainRects(d.update(second))).toEqual([
      { x: 16, y: 200, w: 16, h: 16 },
      { x: 200, y: 200, w: 16, h: 16 },
    ]);
  });

  it("does not take a change at the left edge for one at the right edge of the row above", () => {
    const next = frameFromGlyph(0);
    patchRect(next, 0, 5, 8, 1, 0xffff);
    patchRect(next, W - 8, 5, 8, 1, 0xffff);
    expect(plainRects(syncedTiles().update(next))).toEqual([
      { x: 0, y: 5, w: 8, h: 1 },
      { x: W - 8, y: 5, w: 8, h: 1 },
    ]);
  });

  it("finds a tile whose only change is in the second pixel of a row", () => {
    const next = smallFrame(W, H, [[1, 0]]);
    expect(plainRects(syncedTiles().update(next))).toEqual([{ x: 0, y: 0, w: 8, h: 1 }]);
  });
});

const black = () => new Uint32Array(64 * 64);
const bytes = (pixels: Uint32Array) => new Uint8Array(pixels.buffer);

describe("PixelDiff for other panels", () => {
  const options = { merge: "tiles", pixelFormat: "rgba" } as const;

  it("finds and cuts out a change in a picture with four bytes per pixel", () => {
    const diff = new PixelDiff(64, 64, options);
    diff.synchronize(bytes(black()));
    const next = black();
    next[10 * 64 + 9] = 0xff112233;
    const [command] = diff.update(bytes(next));
    const rects = command?.type === "region" ? command.rects : [];
    expect(rects.map(({ x, y, w, h }) => [x, y, w, h])).toEqual([[8, 10, 8, 1]]);
    expect([...new Uint32Array(rects[0]!.pixels.buffer)]).toEqual([0, 0xff112233, 0, 0, 0, 0, 0, 0]);
    expect(diff.update(bytes(next))).toEqual([]);
  });

  it("sends the whole picture for any change to a panel that takes no parts", () => {
    const diff = new PixelDiff(64, 64, { ...options, partial: false });
    diff.synchronize(bytes(black()));
    expect(diff.update(bytes(black()))).toEqual([]);
    const next = black();
    next[0] = 1;
    const [command] = diff.update(bytes(next));
    expect(command?.type).toBe("full");
    expect(command?.type === "full" && command.rectangle.pixels).toEqual(bytes(next));
  });

  it("prefers few rectangles when each of them is expensive", () => {
    // Two changes next to each other in the same rows: two small rectangles or one band.
    const next = black();
    for (let y = 0; y < 8; y++) {
      next[y * 64] = 1;
      next[y * 64 + 63] = 1;
    }
    const rectsWith = (rectOverheadBytes: number) => {
      const diff = new PixelDiff(64, 64, { ...options, rectOverheadBytes });
      diff.synchronize(bytes(black()));
      const [command] = diff.update(bytes(next));
      return command?.type === "region" ? command.rects.length : 0;
    };
    expect(rectsWith(6)).toBe(2);
    expect(rectsWith(4000)).toBe(1);
  });

  it("refuses a frame in the other format", () => {
    expect(() => new PixelDiff(64, 64, options).update(new Uint8Array(64 * 64 * 2))).toThrow(/16384/);
  });
});

describe("PixelDiff tiles against bands", () => {
  it("takes the tiles when both cost the same", () => {
    // Rows 0 and 2 change in the same 8 columns: two bands of one row cost 2 x (16 + 16), one tile of three rows 48 + 16.
    const d = new PixelDiff(W, H, { merge: "tiles", rectOverheadBytes: 16 });
    d.update(frameFromGlyph(0));
    const next = frameFromGlyph(0);
    patchRect(next, 0, 0, 8, 1, 1);
    patchRect(next, 0, 2, 8, 1, 1);
    const [command] = d.update(next);
    expect(command?.type === "region" && command.rects.map(({ x, y, w, h }) => [x, y, w, h])).toEqual([
      [0, 0, 8, 3],
    ]);
  });
});
