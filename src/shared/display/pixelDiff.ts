/**
 * Pixel-level drawing abstraction with automatic dirty-rectangle transfer.
 *
 * You hand this layer the *complete desired frame* (RGB565) each tick; it
 * figures out which pixels actually changed since the last send and transfers
 * only those regions. No widgets/templates are needed — any drawing works.
 *
 * Fallback: when the regions would cost as many bytes as a full frame, the whole
 * frame is sent in one command. Only the bytes count: the panel takes them at a
 * constant rate, however they are split up (D87).
 */

export interface DrawRect {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Compact RGB565 (little-endian) pixels for exactly this region. */
  rgb565: Uint8Array;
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
}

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
  private readonly device: Uint16Array; // what is currently on the screen
  private alignment: number;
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
    this.device = new Uint16Array(width * height);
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
   * @param frameRgb565 a full-size RGB565 frame that is known to be on the device
   */
  synchronize(frameRgb565: Uint8Array): void {
    const expectedBytes = this.width * this.height * 2;
    if (frameRgb565.byteLength !== expectedBytes) {
      throw new Error(`Expected ${expectedBytes} RGB565 bytes, got ${frameRgb565.byteLength}`);
    }
    const frame16 = new Uint16Array(frameRgb565.buffer, frameRgb565.byteOffset, this.width * this.height);
    this.device.set(frame16);
    this.firstUpdate = false;
  }

  /** Compare a desired frame (full-size RGB565, little-endian) against the
   *  device and return the minimal draw commands to send.
   *  @param nextRgb565 the complete desired frame as RGB565 bytes
   *  @returns the draw commands (full frame or region rectangles) to send */
  update(nextRgb565: Uint8Array): DrawCommand[] {
    const w = this.width;
    const h = this.height;
    const n = w * h;
    const next16 = new Uint16Array(nextRgb565.buffer, nextRgb565.byteOffset, n);

    // Per-row changed column span (reused buffers, reset per call)
    const rowMinX = this.rowMinX;
    const rowMaxX = this.rowMaxX;
    rowMinX.fill(-1);
    rowMaxX.fill(-1);

    if (w % 2 === 0) {
      // Fast path: compare 2 pixels per Uint32 word
      const wordsPerRow = w / 2;
      const next32 = new Uint32Array(next16.buffer, next16.byteOffset, wordsPerRow * h);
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
      // Slow path: odd width, per-pixel compare
      for (let y = 0; y < h; y++) {
        const base = y * w;
        for (let x = 0; x < w; x++) {
          const idx = base + x;
          if (next16[idx] === this.device[idx]) continue;
          if (rowMinX[y] === -1) rowMinX[y] = x;
          rowMaxX[y] = Math.max(rowMaxX[y]!, x);
        }
      }
    }

    // Very fragmented changes would make many small transactions in "tiles" mode: use bands then.
    const tiles = this.merge === "tiles" ? this.tileRects(next16) : null;
    const rects = tiles && tiles.length <= MAX_TILE_REGIONS ? tiles : this.bandRects();

    if (rects.length === 0) {
      // Nothing changed — unless this is the very first update.
      if (this.firstUpdate) {
        this.firstUpdate = false;
        this.device.set(next16);
        return [{ type: "full", rectangle: this.extractRect(next16, 0, 0, w, h) }];
      }
      return [];
    }

    // Select the transfer by estimated wire cost, including one 6-byte command
    // header per region. The share of the changed area does not matter (D87).
    let regionWireBytes = 0;
    for (const r of rects) {
      regionWireBytes += r.w * r.h * 2 + 6;
    }
    const fullWireBytes = n * 2 + 6;
    const useFullFrame = this.firstUpdate || regionWireBytes >= fullWireBytes;
    this.firstUpdate = false;

    if (useFullFrame) {
      this.device.set(next16);
      return [{ type: "full", rectangle: this.extractRect(next16, 0, 0, w, h) }];
    }

    // Send regions, commit each to the device buffer
    const out: DrawRect[] = [];
    for (const r of rects) {
      this.copyRegionToDevice(next16, r.x, r.y, r.w, r.h);
      out.push(this.extractRect(next16, r.x, r.y, r.w, r.h));
    }
    return [{ type: "region", rects: out }];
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
   * @param next16 the desired frame
   * @returns the tile rectangles (disjoint, covering every changed pixel)
   */
  private tileRects(next16: Uint16Array): Rect[] {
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
        if (next16[base + x] !== this.device[base + x]) rowTiles[y * gridW + Math.floor(x / tileW)] = 1;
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

  /** Extract a compact RGB565 byte buffer for a rectangular region of the frame.
   *  @param frame the full-frame Uint16 view to extract from
   *  @param x region left edge (frame coordinates)
   *  @param y region top edge (frame coordinates)
   *  @param w region width
   *  @param h region height
   *  @returns the region rectangle with a packed RGB565 byte buffer */
  private extractRect(frame: Uint16Array, x: number, y: number, w: number, h: number): DrawRect {
    const out = new Uint16Array(w * h);
    for (let j = 0; j < h; j++) {
      const srcBase = (y + j) * this.width + x;
      const dstBase = j * w;
      for (let i = 0; i < w; i++) out[dstBase + i] = frame[srcBase + i]!;
    }
    return { x, y, w, h, rgb565: new Uint8Array(out.buffer) };
  }

  private copyRegionToDevice(frame: Uint16Array, x: number, y: number, w: number, h: number): void {
    for (let j = 0; j < h; j++) {
      const srcBase = (y + j) * this.width + x;
      for (let i = 0; i < w; i++) this.device[srcBase + i] = frame[srcBase + i]!;
    }
  }
}
