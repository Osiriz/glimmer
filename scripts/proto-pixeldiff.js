// Pixel-level dirty-rectangle abstraction (prototype):
// given a desired full frame, compute the minimal dirty regions vs. the
// last-sent (device) frame — no widgets/templates.
// Usage: node proto-pixeldiff.js
"use strict";

const W = 320, H = 480;
const N = W * H;

// Device frame buffer: what is currently on the screen, RGB565 (16-bit/px).
const device = new Uint16Array(N);

// --- Core: diff `next` vs `device`, emit dirty rects, commit to device -------
function renderFrame(next) {
  // 1) Per-row changed column range
  const rowMinX = new Int16Array(H).fill(-1);
  const rowMaxX = new Int16Array(H).fill(-1);
  const next32 = new Uint32Array(next.buffer); // 2 px/word
  const dev32 = new Uint32Array(device.buffer);
  const wordsPerRow = W / 2;

  for (let y = 0; y < H; y++) {
    const baseW = y * wordsPerRow;
    for (let ww = 0; ww < wordsPerRow; ww++) {
      const nw = next32[baseW + ww], dw = dev32[baseW + ww];
      if (nw === dw) continue;
      const px = ww * 2;
      if ((nw & 0xffff) !== (dw & 0xffff)) {
        if (rowMinX[y] === -1) rowMinX[y] = px;
        rowMaxX[y] = Math.max(rowMaxX[y], px);
      }
      if ((nw >>> 16) !== (dw >>> 16)) {
        if (rowMinX[y] === -1) rowMinX[y] = px + 1;
        rowMaxX[y] = Math.max(rowMaxX[y], px + 1);
      }
    }
  }

  // 2) Merge contiguous changed rows into bands
  const rects = [];
  let y = 0;
  while (y < H) {
    if (rowMinX[y] === -1) { y++; continue; }
    let bandMinX = rowMinX[y], bandMaxX = rowMaxX[y];
    const yStart = y;
    let yEnd = y;
    y++;
    while (y < H && rowMinX[y] !== -1) {
      bandMinX = Math.min(bandMinX, rowMinX[y]);
      bandMaxX = Math.max(bandMaxX, rowMaxX[y]);
      yEnd = y;
      y++;
    }
    rects.push({ x: bandMinX, y: yStart, w: bandMaxX - bandMinX + 1, h: yEnd - yStart + 1 });
  }

  // 3) Commit to device buffer + count bytes
  let bytes = 0;
  for (const r of rects) {
    for (let j = 0; j < r.h; j++) {
      const sBase = (r.y + j) * W + r.x;
      for (let xx = 0; xx < r.w; xx++) device[sBase + xx] = next[sBase + xx];
    }
    bytes += r.w * r.h * 2;
  }
  return { rects, bytes };
}

// --- Scenario -----------------------------------------------------------------
const base = new Uint16Array(N);
for (let i = 0; i < N; i++) base[i] = (i * 7) & 0xffff;
const next = new Uint16Array(N);
next.set(base);

// Initial: device is blank black -> full frame
{
  const all = renderFrame(next);
  console.log("INITIAL: 1 rect,", bytes(all.bytes), `= ${(all.bytes * 10 / 115200).toFixed(1)} s @115200`);
}

// Ticks: only small 60x20 regions change (like a clock / one text line)
for (let r = 0; r < 6; r++) {
  const x0 = 40 + (r % 8) * 5, y0 = 210 + (r % 3) * 4;
  for (let j = 0; j < 20; j++) {
    for (let i = 0; i < 60; i++) {
      next[(y0 + j) * W + (x0 + i)] = (0xdddd + r + j + i) & 0xffff;
    }
  }
  const res = renderFrame(next);
  console.log(`tick ${r}: ${res.rects.length} rect(s), ${bytes(res.bytes)}, ${(res.bytes * 10 / 115200).toFixed(2)} s @115200`);
}

const fullBytes = N * 2;
console.log("---");
console.log(`Vollbild = ${bytes(fullBytes)} (${(fullBytes * 10 / 115200).toFixed(1)} s)`);

function bytes(b) {
  return b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(2)} MB`;
}