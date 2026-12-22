// A/B benchmark: current RGB565 conversion vs optimized approaches.
// Simulates the real workload: 320x480 RGBA → RGB565 LE.
"use strict";

const W = 320, H = 480;
const N = W * H;
const RUNS = 50;

// Deterministic-ish pseudo-random RGBA (realistic data; not all black)
const data = new Uint8ClampedArray(N * 4);
let seed = 12345;
for (let i = 0; i < data.length; i++) {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  data[i] = seed & 0xff;
}

function timeIt(label, fn) {
  // warmup
  for (let i = 0; i < 5; i++) fn();
  const t0 = performance.now();
  for (let i = 0; i < RUNS; i++) fn();
  const dt = (performance.now() - t0) / RUNS;
  console.log(`${label.padEnd(46)} ${dt.toFixed(2)} ms / frame`);
  return dt;
}

// --- Variant A: current (loop with 4 byte reads + 2 byte writes) ---
function currentLoop() {
  const out = new Uint16Array(N);
  for (let i = 0; i < N; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    out[i] = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
  }
  return new Uint8Array(out.buffer);
}

// --- Variant B: Uint32 word reads (LE), direct 16-bit store, no byte pass ---
function u32Loop() {
  const u32 = new Uint32Array(data.buffer, data.byteOffset, N);
  const out = new Uint16Array(N);
  for (let i = 0; i < N; i++) {
    const w = u32[i]; // 0xAABBGGRR on little-endian
    const r = w & 0xff, g = (w >>> 8) & 0xff, b = (w >>> 16) & 0xff;
    out[i] = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
  }
  return new Uint8Array(out.buffer); // LE → byte stream
}

// --- Variant C: reused output buffer (no per-frame allocation) ---
const reusedOut = new Uint16Array(N);
function reusedLoop() {
  const u32 = new Uint32Array(data.buffer, data.byteOffset, N);
  for (let i = 0; i < N; i++) {
    const w = u32[i];
    const r = w & 0xff, g = (w >>> 8) & 0xff, b = (w >>> 16) & 0xff;
    reusedOut[i] = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
  }
  return new Uint8Array(reusedOut.buffer);
}

// Correctness check: all three produce identical bytes
const a = currentLoop();
const b = u32Loop();
const c = reusedLoop();
const ok = Buffer.from(a).equals(Buffer.from(b)) && Buffer.from(a).equals(Buffer.from(c));
console.log(`correctness A==B==C: ${ok}`);
console.log(`bytes/frame: ${a.length}  (theoretical min at 115200 baud 8N1: ${(a.length * 10 / 115200).toFixed(1)} s)`);
console.log("---");

timeIt("A: current loop (byte reads + byte pass)", currentLoop);
timeIt("B: Uint32 reads, direct store", u32Loop);
timeIt("C: Uint32 reads + reused buffer", reusedLoop);