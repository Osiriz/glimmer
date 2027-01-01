import { describe, expect, it } from "vitest";
import {
  COLUMN_GAP,
  FORM_COLUMN_WIDTH,
  PAGE_MARGIN,
  PREVIEW_COLUMN_CHROME,
  PREVIEW_MAX_SIDE,
  contentWidthFor,
  previewColumnWidth,
  previewDivisor,
} from "./previewLayout";
import { TURING_USB_MODELS } from "./usb/turingUsbModels";

/** A screen that holds any window. */
const WIDE = 100_000;

describe("previewColumnWidth / contentWidthFor", () => {
  it("adds the frames of the card to the preview", () => {
    expect(previewColumnWidth(480)).toBe(480 + PREVIEW_COLUMN_CHROME);
  });

  it("adds the form column, the gap and both page margins to the column", () => {
    expect(contentWidthFor(480)).toBe(
      FORM_COLUMN_WIDTH + COLUMN_GAP + previewColumnWidth(480) + 2 * PAGE_MARGIN,
    );
  });

  it("fits the default window for the previews that were always 1:1", () => {
    expect(contentWidthFor(480)).toBeLessThanOrEqual(1180);
  });
});

describe("previewDivisor", () => {
  it.each([
    ["3.5 inch portrait", 320, 480],
    ["3.5 inch landscape", 480, 320],
    ["5 inch portrait", 480, 800],
    ["5 inch landscape", 800, 480],
  ])("shows %s pixel for pixel", (_name, width, height) => {
    expect(previewDivisor(width, height, WIDE)).toBe(1);
  });

  it.each([
    ["7 inch portrait", 600, 1024],
    ["7 inch landscape", 1024, 600],
  ])("halves %s", (_name, width, height) => {
    expect(previewDivisor(width, height, WIDE)).toBe(2);
  });

  it("takes a bigger divisor when the screen cannot hold the window of a smaller one", () => {
    // 800 x 480 needs contentWidthFor(800) = 1470; 400 x 240 needs 1070.
    expect(previewDivisor(800, 480, 1400)).toBe(2);
  });

  it("takes a divisor whose window fills the screen exactly", () => {
    expect(previewDivisor(800, 480, contentWidthFor(800))).toBe(1);
  });

  it("keeps the first divisor under the size limit when the screen is too small for any", () => {
    expect(previewDivisor(1024, 600, 500)).toBe(2);
  });

  it("skips a divisor that leaves half pixels", () => {
    // Halved, 1206 would fit the limit, but 603 has no half.
    expect(previewDivisor(603, 1206, WIDE)).toBe(3);
    expect(previewDivisor(502, 1004, WIDE)).toBe(2);
  });

  it("takes the first of several divisors when the screen is too small for all of them", () => {
    expect(previewDivisor(1920, 480, 500)).toBe(Math.ceil(1920 / PREVIEW_MAX_SIDE));
    // 1206 / 800 rounded up is 2, which would leave half pixels.
    expect(previewDivisor(603, 1206, 500)).toBe(3);
  });

  it("still scales a size down that shares no divisor with the limit", () => {
    // 1001 x 999 share no divisor but 1.
    expect(previewDivisor(1001, 999, WIDE)).toBe(2);
  });

  it.each([...TURING_USB_MODELS.values()].map((model) => [model.inches, model.native] as const))(
    "shows a %s inch USB display in a size the window can hold",
    (_inches, { width, height }) => {
      for (const long of [
        width / previewDivisor(width, height, WIDE),
        height / previewDivisor(width, height, WIDE),
      ]) {
        expect(long).toBeLessThanOrEqual(PREVIEW_MAX_SIDE);
        expect(long).toBeGreaterThanOrEqual(90);
      }
    },
  );

  it("brings a size over the limit under it", () => {
    expect(previewDivisor(900, 600, WIDE)).toBe(2);
    expect(900 / 2).toBeLessThanOrEqual(PREVIEW_MAX_SIDE);
  });
});
