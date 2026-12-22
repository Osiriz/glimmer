import { describe, expect, it } from "vitest";
import { previewScaleDivisor } from "./previewScale";

describe("previewScaleDivisor", () => {
  it("shows the 3.5 inch panel pixel for pixel on a wide window", () => {
    expect(previewScaleDivisor(320, 480, 1400)).toBe(1);
  });

  it("shows it pixel for pixel on a narrow window that holds it in one column", () => {
    expect(previewScaleDivisor(320, 480, 500)).toBe(1);
  });

  it("makes a preview smaller when the window cannot hold it", () => {
    expect(previewScaleDivisor(800, 480, 600)).toBeGreaterThan(1);
  });

  it("counts the form column only below the width of the two-column layout", () => {
    // 800 x 480 needs 1470 px of content at full size: only the narrow rule (one column, plus the form column) holds it.
    expect(previewScaleDivisor(800, 480, 1400)).toBe(2);
    expect(previewScaleDivisor(800, 480, 1024)).toBe(4);
    expect(previewScaleDivisor(800, 480, 1023)).toBe(1);
  });

  it("adds the form column and the gap below the two-column layout", () => {
    expect(previewScaleDivisor(800, 480, 902)).toBe(1);
    expect(previewScaleDivisor(800, 480, 901)).toBe(2);
  });

  it("halves a display that is longer than 800 px", () => {
    expect(previewScaleDivisor(1280, 800, 3000)).toBe(2);
  });
});
