/**
 * How large the preview of the display is on the page. The Windows app shows the preview pixel for pixel up to a long
 * side of 800 px and otherwise at a whole-number fraction (`shared/display/previewLayout.ts`); the page does the same, and
 * also fits it to the width of the browser window.
 */

import { COLUMN_GAP, FORM_COLUMN_WIDTH, previewDivisor } from "../../src/shared/display/previewLayout";

/** The window width from which the page has two columns (`--bp-wide` of the style sheet). */
export const WIDE_LAYOUT_MIN_WIDTH = 1024;

/**
 * The whole-number divisor to show a preview at.
 * @param width the frame width in pixels
 * @param height the frame height in pixels
 * @param viewportWidth the width of the browser window in pixels
 * @returns 1 for pixel for pixel, 2 for half size, and so on
 */
export function previewScaleDivisor(width: number, height: number, viewportWidth: number): number {
  // With two columns the form column and the gap take their share; in one column only the preview card has to fit.
  const available =
    viewportWidth >= WIDE_LAYOUT_MIN_WIDTH ? viewportWidth : viewportWidth + FORM_COLUMN_WIDTH + COLUMN_GAP;
  return previewDivisor(width, height, available);
}
