import { describe, expect, it } from "vitest";
import {
  BASE_LONG_SIDE,
  BASE_SHORT_SIDE,
  displayScale,
  isLowUprightPage,
  ROOMY_SHORT_SIDE,
} from "./displayScale";

describe("displayScale", () => {
  it("leaves the 3.5 inch panel as drawn, in both orientations", () => {
    expect(displayScale(BASE_SHORT_SIDE, BASE_LONG_SIDE)).toEqual({ zoom: 1, extraHeight: 0, hairline: 1 });
    expect(displayScale(BASE_LONG_SIDE, BASE_SHORT_SIDE)).toEqual({ zoom: 1, extraHeight: 0, hairline: 1 });
  });

  it("scales by the ratio of the short sides and reports the extra height in portrait", () => {
    const five = displayScale(480, 800);
    expect(five.zoom).toBeCloseTo(1.5, 10);
    expect(five.extraHeight).toBeCloseTo(800 / 1.5 - BASE_LONG_SIDE, 10);
  });

  it("scales the same way in landscape, without extra height (the grid takes the extra width)", () => {
    expect(displayScale(800, 480)).toEqual({
      zoom: 1.5,
      extraHeight: 0,
      hairline: expect.closeTo(2.01 / 1.5, 10),
    });
  });

  it("keeps the height the layout needs on a square display", () => {
    expect(displayScale(480, 480)).toEqual({ zoom: 1, extraHeight: 0, hairline: 1 });
    expect(displayScale(960, 960).zoom).toBe(2);
  });

  it.each([
    [480, 1920],
    [1920, 480],
    [440, 1920],
  ])("gives a bar of %i×%i the zoom of its short side", (width, height) => {
    expect(displayScale(width, height).zoom).toBe(Math.min(width, height) / BASE_SHORT_SIDE);
  });

  it.each([
    [600, 1024],
    [1024, 600],
    [800, 1280],
    [1280, 800],
    [720, 2560],
    [1080, 2320],
    [666, 2560],
  ])("gives a large display of %i×%i a layout with more room", (width, height) => {
    const { zoom } = displayScale(width, height);
    expect(Math.min(width, height) / zoom).toBeCloseTo(ROOMY_SHORT_SIDE, 10);
    expect(Math.max(width, height) / zoom).toBeGreaterThanOrEqual(BASE_LONG_SIDE);
  });

  it("never gives a large square display less height than the layout needs", () => {
    expect(1240 / displayScale(1080, 1240).zoom).toBeCloseTo(BASE_LONG_SIDE, 10);
    expect(displayScale(720, 720).zoom).toBe(1.5);
  });

  it("never shrinks and never reports a negative extra height", () => {
    expect(displayScale(200, 300)).toEqual({ zoom: 1, extraHeight: 0, hairline: 1 });
    expect(displayScale(320, 400).extraHeight).toBe(0);
  });

  it("does not scale a size that is not usable", () => {
    for (const [width, height] of [
      [0, 480],
      [0, 1000],
      [1000, 0],
      [320, 0],
      [-1, 480],
      [Number.NaN, 480],
      [320, Number.POSITIVE_INFINITY],
    ] as const) {
      expect(displayScale(width, height)).toEqual({ zoom: 1, extraHeight: 0, hairline: 1 });
    }
  });

  it("gives a hairline that is a whole number of device pixels (plus a margin that rounding cannot eat)", () => {
    for (const [width, height] of [
      [480, 800],
      [600, 1024],
      [800, 480],
      [1024, 600],
    ] as const) {
      const scale = displayScale(width, height);
      const device = scale.hairline * scale.zoom;
      expect(Math.floor(device)).toBe(2);
      expect(device - 2).toBeGreaterThan(0.005);
    }
    expect(displayScale(320, 480).hairline).toBe(1);
  });
});

describe("isLowUprightPage", () => {
  it("means square and upright pages lower than the layouts, and they are not enlarged", () => {
    for (const [width, height] of [
      [400, 400],
      [320, 320],
      [240, 320],
      [479, 479],
    ] as const) {
      expect(isLowUprightPage(width, height), `${width}x${height}`).toBe(true);
      expect(displayScale(width, height).zoom, `${width}x${height}`).toBe(1);
    }
  });

  it("leaves landscape and higher pages alone", () => {
    for (const [width, height] of [
      [480, 320],
      [320, 240],
      [320, 480],
      [480, 480],
      [480, 800],
      [720, 720],
    ] as const) {
      expect(isLowUprightPage(width, height), `${width}x${height}`).toBe(false);
    }
  });
});
