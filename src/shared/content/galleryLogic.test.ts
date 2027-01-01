import { describe, expect, it } from "vitest";
import { fitImage, shouldAdvanceGallery } from "./galleryLogic";

describe("fitImage", () => {
  it("contain: a wide image is letterboxed vertically", () => {
    expect(fitImage(200, 100, 320, 480, false)).toEqual({ x: 0, y: (480 - 160) / 2, w: 320, h: 160 });
  });
  it("cover: the same image fills the frame and overflows horizontally", () => {
    const r = fitImage(200, 100, 320, 480, true)!;
    expect(r.h).toBe(480);
    expect(r.w).toBe(960);
    expect(r.x).toBe((320 - 960) / 2);
    expect(r.y).toBe(0);
  });
  it("returns null for an image without size", () => {
    expect(fitImage(0, 10, 320, 480, true)).toBeNull();
    expect(fitImage(10, 0, 320, 480, false)).toBeNull();
  });
});

describe("shouldAdvanceGallery", () => {
  it("advances once the interval elapsed", () => {
    expect(shouldAdvanceGallery(3, 0, 31_000, 0, 30_000)).toBe(true);
    expect(shouldAdvanceGallery(3, 0, 29_999, 0, 30_000)).toBe(false);
  });
  it("never advances without files or before the first image", () => {
    expect(shouldAdvanceGallery(0, 0, 99_999, 0, 1)).toBe(false);
    expect(shouldAdvanceGallery(3, -1, 99_999, 0, 1)).toBe(false);
  });
});

describe("fitImage and shouldAdvanceGallery, edges", () => {
  it("contain: a tall image is fitted to the height", () => {
    expect(fitImage(100, 400, 320, 480, false)).toEqual({ x: (320 - 120) / 2, y: 0, w: 120, h: 480 });
  });

  it("advances exactly when the interval is reached", () => {
    expect(shouldAdvanceGallery(3, 0, 30_000, 0, 30_000)).toBe(true);
  });
});

describe("shouldAdvanceGallery and the time since the last picture", () => {
  it("measures the time since the last switch", () => {
    expect(shouldAdvanceGallery(3, 0, 10_500, 10_000, 1000)).toBe(false);
  });
});
