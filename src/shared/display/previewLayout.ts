/**
 * How large the preview of a display is and how wide the main window has to be to show it (D52). The preview is
 * shown pixel for pixel up to a long side of `PREVIEW_MAX_SIDE`; a bigger display is shown at half size (or less)
 * so every preview pixel is a whole block of display pixels. The window grows to fit the preview instead of the
 * preview shrinking to fit the window, as far as the screen allows.
 *
 * The widths below describe the page in `renderer/styles.css` (the form column, the gap, the page margin and the
 * frames of the preview card); change them together.
 */

/** The longest side of a preview in pixels that is still shown 1:1 (the 5" panel in landscape is 800 px wide). */
export const PREVIEW_MAX_SIDE = 800;

/** The width of the form column at the default window width (6fr of 1152 px less margin and gap). */
export const FORM_COLUMN_WIDTH = 536;

/** The gap between the two columns (`--gutter-xl`). */
export const COLUMN_GAP = 32;

/** The margin left and right of the page content (`--page-margin`). */
export const PAGE_MARGIN = 24;

/** What the preview card adds to the preview: card padding and border (2 * 25 px) and bezel border (2 * 2 px). */
export const PREVIEW_COLUMN_CHROME = 54;

/**
 * The width of the preview column.
 * @param previewWidth the width of the preview box in pixels
 * @returns the width the right column needs
 */
export function previewColumnWidth(previewWidth: number): number {
  return previewWidth + PREVIEW_COLUMN_CHROME;
}

/**
 * The content width of the main window that shows a preview without cutting it off.
 * @param previewWidth the width of the preview box in pixels
 * @returns the content width in pixels (page margins included)
 */
export function contentWidthFor(previewWidth: number): number {
  return FORM_COLUMN_WIDTH + COLUMN_GAP + previewColumnWidth(previewWidth) + 2 * PAGE_MARGIN;
}

/**
 * The whole-number scale the preview is shown at: the smallest divisor of both sides that brings the long side
 * to `PREVIEW_MAX_SIDE` and that a window on the screen can still hold. A screen too small for any such divisor
 * does not change the choice (the page scrolls then). A size without such a divisor (666×2560) is still brought under
 * the limit, only its preview pixels are no whole blocks.
 * @param width the frame width in pixels
 * @param height the frame height in pixels
 * @param maxContentWidth the widest content a window can have on this screen
 * @returns 1 for a preview shown pixel for pixel, 2 for half size, and so on
 */
export function previewDivisor(width: number, height: number, maxContentWidth: number): number {
  let fitsLimit = 0;
  for (let divisor = 1; divisor <= Math.min(width, height); divisor++) {
    if (width % divisor !== 0 || height % divisor !== 0) continue;
    if (Math.max(width, height) / divisor > PREVIEW_MAX_SIDE) continue;
    if (contentWidthFor(width / divisor) <= maxContentWidth) return divisor;
    if (fitsLimit === 0) fitsLimit = divisor;
  }
  return fitsLimit === 0 ? Math.ceil(Math.max(width, height) / PREVIEW_MAX_SIDE) : fitsLimit;
}
