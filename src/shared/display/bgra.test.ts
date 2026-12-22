import { describe, expect, it } from "vitest";
import { bgraToRgba } from "./bgra";

/**
 * A pseudo-random byte sequence.
 * @param length the number of bytes
 * @returns the bytes
 */
function noise(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  let seed = 12345;
  for (let i = 0; i < length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    bytes[i] = seed >>> 16;
  }
  return bytes;
}

/**
 * The reference result: red and blue swapped byte by byte.
 * @param source the BGRA bytes
 * @returns the RGBA bytes
 */
function reference(source: Uint8Array): number[] {
  const out: number[] = [];
  for (let o = 0; o < source.length; o += 4)
    out.push(source[o + 2]!, source[o + 1]!, source[o]!, source[o + 3]!);
  return out;
}

describe("bgraToRgba", () => {
  it("swaps red and blue and keeps green and alpha (aligned source)", () => {
    const source = noise(64);
    const target = new Uint8ClampedArray(64);
    bgraToRgba(source, target);
    expect([...target]).toEqual(reference(source));
  });

  it("gives the same result for a source that is not aligned to 4 bytes", () => {
    const backing = noise(65);
    const source = backing.subarray(1);
    const target = new Uint8ClampedArray(64);
    bgraToRgba(source, target);
    expect([...target]).toEqual(reference(source));
  });

  it("overwrites a reused target completely", () => {
    const target = new Uint8ClampedArray(16).fill(7);
    const source = noise(16);
    bgraToRgba(source, target);
    expect([...target]).toEqual(reference(source));
  });
});

/**
 * A source that counts how often its underlying buffer is looked at: only the 32-bit path needs it.
 * @param bytes the bytes of the source
 * @param offset the byte offset of the source in a larger buffer
 * @returns the source and the number of reads of its buffer
 */
function watched(bytes: Uint8Array, offset: number): { source: Uint8Array; reads: () => number } {
  const backing = new Uint8Array(offset + bytes.length);
  backing.set(bytes, offset);
  const source = new Uint8Array(backing.buffer, offset, bytes.length);
  let reads = 0;
  Object.defineProperty(source, "buffer", {
    get: () => {
      reads += 1;
      return backing.buffer;
    },
  });
  return { source, reads: () => reads };
}

describe("bgraToRgba: which way it works", () => {
  it("works on 32-bit words when the source is aligned to 4 bytes, also away from the start of its buffer", () => {
    for (const offset of [0, 4, 8]) {
      const bytes = noise(64);
      const { source, reads } = watched(bytes, offset);
      const target = new Uint8ClampedArray(64);
      bgraToRgba(source, target);
      expect(reads(), String(offset)).toBeGreaterThan(0);
      expect(Array.from(target), String(offset)).toEqual(reference(bytes));
    }
  });

  it("works byte by byte when the source is not aligned", () => {
    for (const offset of [1, 2, 3, 5]) {
      const bytes = noise(64);
      const { source, reads } = watched(bytes, offset);
      const target = new Uint8ClampedArray(64);
      bgraToRgba(source, target);
      expect(reads(), String(offset)).toBe(0);
      expect(Array.from(target), String(offset)).toEqual(reference(bytes));
    }
  });
});

describe("bgraToRgba beyond the source", () => {
  it("leaves the rest of a larger target alone (unaligned source)", () => {
    const source = noise(9).subarray(1);
    const target = new Uint8ClampedArray(16).fill(7);
    bgraToRgba(source, target);
    expect([...target.subarray(0, 8)]).toEqual(reference(source));
    expect([...target.subarray(8)]).toEqual(Array.from({ length: 8 }, () => 7));
  });

  it("ignores a trailing partial pixel of an unaligned source", () => {
    const source = noise(8).subarray(1); // 7 bytes: one pixel and three bytes
    const target = new Uint8ClampedArray(7).fill(7);
    bgraToRgba(source, target);
    expect([...target.subarray(0, 4)]).toEqual(reference(source.subarray(0, 4)));
    expect([...target.subarray(4)]).toEqual([7, 7, 7]);
  });
});
