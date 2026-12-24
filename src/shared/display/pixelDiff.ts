/**
 * Pixel-level drawing abstraction with automatic dirty-rectangle transfer.
 *
 * You hand this layer the *complete desired frame* (in the pixel format of the panel) each tick; it
 * figures out which pixels actually changed since the last send and transfers
 * only those regions. No widgets/templates are needed — any drawing works.
 *
 * Fallback: when the regions would cost as many bytes as a full frame, the whole
 * frame is sent in one command. Only the bytes count: the panel takes them at a
 * constant rate, however they are split up (D87). A panel that pauses after every rectangle counts the pause as bytes
 * (`rectOverheadBytes`), and one that only takes whole pictures always gets a full frame (`partial`).
 */

import type { PixelFormat } from "./panelDriver";
import { BYTES_PER_PIXEL } from "./panelDriver";

export interface DrawRect {
  x: number;
  y: number;
  w: number;
  h: number;
  /** The pixels of exactly this region, in the format of the frame. */
  pixels: Uint8Array;
}

export type DrawCommand = { type: "full"; rectangle: DrawRect } | { type: "region"; rects: DrawRect[] };

/**
 * How changed pixels are grouped into rectangles.
 * - "bands": contiguous changed rows become one rectangle spanning the union of their columns (coarse, few headers).
 * - "tiles": changed `alignment`-wide x 8-row tiles become separate rectangles, so changes far apart in the
 *   same rows are not joined into one wide band. EXPERIMENTAL until verified on a real panel (cdp-hwtest.mjs).
 */
export type MergeStrategy = "bands" | "tiles";

export interface PixelDiffOptions {
  /** Align dirty-rect x and width to this pixel multiple (default 8). Set 1 to disable. */
  alignment?: number;
  /** Rectangle grouping (default "bands"). */
  merge?: MergeStrategy;
  /** The format of the frames (default "rgb565"). */
  pixelFormat?: PixelFormat;
  /** Whether the panel takes parts of the picture (default true). */
  partial?: boolean;
  /** What a rectangle costs besides its pixels, in bytes (default 6, the header of the Rev A protocol). */
  rectOverheadBytes?: number;
}

/** One array element per pixel. */
type Pixels = Uint16Array | Uint32Array;

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Height of one tile row in "tiles" mode. */
const TILE_ROWS = 8;
/** More tile rectangles than this fall back to bands for that update (bounds the number of transactions). */
export const MAX_TILE_REGIONS = 64;

/** Tracks the device state and produces minimal transfer commands per tick. */
export class PixelDiff {
  private readonly width: number;
  private readonly height: number;
  private readonly device: Pixels; // what is currently on the screen
  private readonly bytesPerPixel: number;
  private readonly partial: boolean;
  private readonly rectOverheadBytes: number;
  private readonly alignment: number;
  private readonly merge: MergeStrategy;
  private firstUpdate = false;
  // Reusable per-row changed-span buffers: allocated once and reset per call
  // to avoid per-tick garbage in the long-running render loop.
  private readonly rowMinX: Int16Array;
  private readonly rowMaxX: Int16Array;
  // Changed tile columns per pixel row ("tiles" mode only), allocated on first use.
  private rowTiles: Uint8Array | null = null;

  constructor(width: number, height: number, options: PixelDiffOptions = {}) {
    this.width = width;
    this.height = height;
    this.bytesPerPixel = BYTES_PER_PIXEL[options.pixelFormat ?? "rgb565"];
    this.device =
      this.bytesPerPixel === 2 ? new Uint16Array(width * height) : new Uint32Array(width * height);
    this.partial = options.partial ?? true;
    this.rectOverheadBytes = options.rectOverheadBytes ?? 6;
    this.rowMinX = new Int16Array(height).fill(-1);
    this.rowMaxX = new Int16Array(height).fill(-1);
    this.alignment = options.alignment ?? 8;
    this.merge = options.merge ?? "bands";
    // The real device may hold leftover content from a previous run, so we can't
    // assume it is blank-black. Force the first update to be a full frame.
    this.firstUpdate = true;
  }

  /**
   * Forget what the device shows: the next update() is a full frame. Call it
   * after a failed transfer, because update() already moved the baseline to the
   * new frame and a retry would otherwise find "no difference" and send nothing.
   */
  invalidate(): void {
    this.firstUpdate = true;
  }

  /**
   * Set the software baseline to a frame that was already sent successfully.
   * This avoids an unnecessary initial full-frame transfer after a manual draw.
   * @param frame a full-size frame that is known to be on the device
   */
  synchronize(frame: Uint8Array): void {
    this.device.set(this.view(frame));
    this.firstUpdate = false;
  }

  /**
   * Look at a frame pixel by pixel.
   * @param frame the bytes of a full-size frame
   * @returns one element per pixel, on the same memory
   * @throws Error for a frame of another size or format
   */
  private view(frame: Uint8Array): Pixels {
    const pixels = this.width * this.height;
    const expectedBytes = pixels * this.bytesPerPixel;
    if (frame.byteLength !== expectedBytes) {
      throw new Error(`Expected a frame of ${expectedBytes} bytes, got ${frame.byteLength}`);
    }
    return this.bytesPerPixel === 2
      ? new Uint16Array(frame.buffer, frame.byteOffset, pixels)
      : new Uint32Array(frame.buffer, frame.byteOffset, pixels);
  }

  /** Compare a desired frame against the device and return the minimal draw commands to send.
   *  @param frame the complete desired frame
   *  @returns the draw commands (full frame or region rectangles) to send */
  update(frame: Uint8Array): DrawCommand[] {
    const w = this.width;
    const h = this.height;
    const next = this.view(frame);

    // Per-row changed column span (reused buffers, reset per call)
    const rowMinX = this.rowMinX;
    const rowMaxX = this.rowMaxX;
    rowMinX.fill(-1);
    rowMaxX.fill(-1);

    if (this.bytesPerPixel === 2 && w % 2 === 0) {
      // Fast path: compare 2 pixels per Uint32 word
      const wordsPerRow = w / 2;
      const next32 = new Uint32Array(next.buffer, next.byteOffset, wordsPerRow * h);
      const dev32 = new Uint32Array(this.device.buffer, 0, wordsPerRow * h);
      for (let y = 0; y < h; y++) {
        const base = y * wordsPerRow;
        for (let ww = 0; ww < wordsPerRow; ww++) {
          const nw = next32[base + ww]!;
          const dw = dev32[base + ww]!;
          if (nw === dw) continue;
          const px = ww * 2;
          if ((nw & 0xffff) !== (dw & 0xffff)) {
            if (rowMinX[y] === -1) rowMinX[y] = px;
            rowMaxX[y] = Math.max(rowMaxX[y]!, px);
          }
          if (nw >>> 16 !== dw >>> 16) {
            if (rowMinX[y] === -1) rowMinX[y] = px + 1;
            rowMaxX[y] = Math.max(rowMaxX[y]!, px + 1);
          }
        }
      }
    } else {
      // Slow path: odd width or 4 bytes per pixel, per-pixel compare
      for (let y = 0; y < h; y++) {
        const base = y * w;
        for (let x = 0; x < w; x++) {
          const idx = base + x;
          if (next[idx] === this.device[idx]) continue;
          if (rowMinX[y] === -1) rowMinX[y] = x;
          rowMaxX[y] = Math.max(rowMaxX[y]!, x);
        }
      }
    }

    const rects = this.changedRects(next);
    if (rects.length === 0 && !this.firstUpdate) return [];

    // Select the transfer by estimated wire cost. The share of the changed area does not matter (D87).
    const full = { x: 0, y: 0, w, h };
    const useFullFrame = this.firstUpdate || !this.partial || this.cost(rects) >= this.cost([full]);
    this.firstUpdate = false;

    if (useFullFrame) {
      this.device.set(next);
      return [{ type: "full", rectangle: this.extractRect(next, full) }];
    }

    // Send regions, commit each to the device buffer
    const out: DrawRect[] = [];
    for (const r of rects) {
      this.copyRegionToDevice(next, r);
      out.push(this.extractRect(next, r));
    }
    return [{ type: "region", rects: out }];
  }

  /**
   * What sending rectangles costs.
   * @param rects the rectangles
   * @returns the pixels and the overhead of every rectangle, in bytes
   */
  private cost(rects: readonly Rect[]): number {
    return rects.reduce((sum, r) => sum + r.w * r.h * this.bytesPerPixel + this.rectOverheadBytes, 0);
  }

  /**
   * Group the changes of the last compare into rectangles.
   * @param next the desired frame
   * @returns the rectangles; tiles only while they are few and cost no more than the bands
   */
  private changedRects(next: Pixels): Rect[] {
    // Very fragmented changes would make many small transactions in "tiles" mode: use bands then.
    const tiles = this.merge === "tiles" ? this.tileRects(next) : null;
    const bands = this.bandRects();
    return tiles && tiles.length <= MAX_TILE_REGIONS && this.cost(tiles) <= this.cost(bands) ? tiles : bands;
  }

  /** Merge contiguous changed rows (rowMinX/rowMaxX of the last compare) into aligned bands.
   *  @returns the band rectangles, x and width aligned to `alignment` */
  private bandRects(): Rect[] {
    const w = this.width;
    const h = this.height;
    const rowMinX = this.rowMinX;
    const rowMaxX = this.rowMaxX;
    const rects: Rect[] = [];
    let y = 0;
    while (y < h) {
      if (rowMinX[y] === -1) {
        y++;
        continue;
      }
      const yStart = y;
      let bandMinX = rowMinX[y]!;
      let bandMaxX = rowMaxX[y]!;
      let yEnd = y;
      y++;
      while (y < h && rowMinX[y] !== -1) {
        bandMinX = Math.min(bandMinX, rowMinX[y]!);
        bandMaxX = Math.max(bandMaxX, rowMaxX[y]!);
        yEnd = y;
        y++;
      }
      rects.push({ x: bandMinX, y: yStart, w: bandMaxX - bandMinX + 1, h: yEnd - yStart + 1 });
    }

    // Keep region starts/widths aligned to 8 px as a testable hypothesis for
    // the reported row shifts. Extend into actual frame pixels; the UI
    // must verify whether this alignment resolves the panel artifacts.
    for (const r of rects) {
      const align = this.alignment;
      const newX = Math.floor(r.x / align) * align;
      const newX1 = Math.min(w - 1, Math.ceil((r.x + r.w) / align) * align - 1);
      r.x = newX;
      r.w = newX1 - newX + 1;
    }
    return rects;
  }

  /**
   * Group the changed pixels into tiles (`alignment` wide, 8 rows high): per tile row, runs of
   * changed tiles become rectangles; identical runs in consecutive tile rows are joined; every
   * rectangle is then cut down to the rows that really changed. x and width stay aligned.
   * @param frame the desired frame
   * @returns the tile rectangles (disjoint, covering every changed pixel)
   */
  private tileRects(frame: Pixels): Rect[] {
    const w = this.width;
    const h = this.height;
    const tileW = this.alignment;
    const gridW = Math.ceil(w / tileW);
    const gridH = Math.ceil(h / TILE_ROWS);
    // Changed tile columns per pixel row; only rows with a change are scanned again.
    if (!this.rowTiles) this.rowTiles = new Uint8Array(h * gridW);
    const rowTiles = this.rowTiles;
    rowTiles.fill(0);
    for (let y = 0; y < h; y++) {
      const minX = this.rowMinX[y]!;
      if (minX === -1) continue;
      const maxX = this.rowMaxX[y]!;
      const base = y * w;
      for (let x = minX; x <= maxX; x++) {
        if (frame[base + x] !== this.device[base + x]) rowTiles[y * gridW + Math.floor(x / tileW)] = 1;
      }
    }

    const rects: Rect[] = [];
    // Open runs: key = startTile * (gridW + 1) + endTile (end exclusive, <= gridW), value = first tile row.
    let open = new Map<number, number>();
    const columns = new Uint8Array(gridW);
    for (let ty = 0; ty <= gridH; ty++) {
      const next = new Map<number, number>();
      if (ty < gridH) {
        columns.fill(0);
        const rowEnd = Math.min(h, (ty + 1) * TILE_ROWS);
        for (let y = ty * TILE_ROWS; y < rowEnd; y++) {
          for (let tx = 0; tx < gridW; tx++) if (rowTiles[y * gridW + tx]) columns[tx] = 1;
        }
        let tx = 0;
        while (tx < gridW) {
          if (!columns[tx]) {
            tx++;
            continue;
          }
          const start = tx;
          while (tx < gridW && columns[tx]) tx++;
          const key = start * (gridW + 1) + tx;
          next.set(key, open.get(key) ?? ty);
        }
      }
      for (const [key, firstTileRow] of open) {
        if (next.has(key)) continue;
        const startTile = Math.floor(key / (gridW + 1));
        const endTile = key % (gridW + 1);
        rects.push(this.trimRows(rowTiles, gridW, startTile, endTile, firstTileRow, ty));
      }
      open = next;
    }
    return rects;
  }

  /**
   * Build the pixel rectangle of a tile run and cut it to the first and last row with a change.
   * @param rowTiles changed tile columns per pixel row
   * @param gridW tile columns per row
   * @param startTile first tile column
   * @param endTile tile column after the last one
   * @param firstTileRow first tile row of the run
   * @param endTileRow tile row after the last one
   * @returns the trimmed rectangle in pixels
   */
  private trimRows(
    rowTiles: Uint8Array,
    gridW: number,
    startTile: number,
    endTile: number,
    firstTileRow: number,
    endTileRow: number,
  ): Rect {
    const rowChanged = (y: number): boolean => {
      for (let tx = startTile; tx < endTile; tx++) if (rowTiles[y * gridW + tx]) return true;
      return false;
    };
    let top = firstTileRow * TILE_ROWS;
    let bottom = Math.min(this.height, endTileRow * TILE_ROWS) - 1;
    // The run exists because one of its rows changed, so both loops stop inside the range.
    while (!rowChanged(top)) top++;
    while (!rowChanged(bottom)) bottom--;
    const x = startTile * this.alignment;
    const x1 = Math.min(this.width, endTile * this.alignment);
    return { x, y: top, w: x1 - x, h: bottom - top + 1 };
  }

  /** Copy the pixels of a rectangle out of the frame.
   *  @param frame the full frame
   *  @param rect the rectangle
   *  @returns the rectangle with its pixels, packed */
  private extractRect(frame: Pixels, rect: Rect): DrawRect {
    const { x, y, w, h } = rect;
    const out = this.bytesPerPixel === 2 ? new Uint16Array(w * h) : new Uint32Array(w * h);
    for (let j = 0; j < h; j++) {
      const start = (y + j) * this.width + x;
      out.set(frame.subarray(start, start + w), j * w);
    }
    return { x, y, w, h, pixels: new Uint8Array(out.buffer) };
  }

  /** Remember a rectangle of the frame as shown.
   *  @param frame the full frame
   *  @param rect the rectangle */
  private copyRegionToDevice(frame: Pixels, rect: Rect): void {
    for (let j = 0; j < rect.h; j++) {
      const start = (rect.y + j) * this.width + rect.x;
      this.device.set(frame.subarray(start, start + rect.w), start);
    }
  }
}
