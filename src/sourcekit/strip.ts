/** Strips of cells side by side, as Uptime Kuma and the history of the Custom API draw them. Used by the card pages. */

/** The least width of a cell with its gap, and the gap, in layout pixels. */
const CELL_PITCH = 7;
const CELL_GAP = 2;

/** The most cells of a strip: more could not be told apart. */
export const MOST_CELLS = 50;
/** From this share of the possible cells on, fewer are taken when they divide the strip better. */
const LEAST_CELLS = 0.8;

/**
 * The number of cells of a strip: as many as fit, a few less when their width comes closer to whole pixels then.
 * Otherwise some cells would be a pixel wider than their neighbours.
 * @param length the length of the strip and one gap in pixels of the display
 * @param pitch the least width of a cell and its gap in these pixels
 * @returns the number of cells, at least one
 */
export function cellCount(length: number, pitch: number): number {
  const fitting = Math.max(1, Math.min(MOST_CELLS, Math.floor(length / pitch)));
  let best = fitting;
  for (let count = fitting; count >= fitting * LEAST_CELLS; count--) {
    if (Math.floor(length) % count < Math.floor(length) % best) best = count;
  }
  return best;
}

/**
 * Divide a strip into cells with gaps of whole pixels of the display, so that all of them are equally wide.
 * @param width the width of the strip in layout pixels
 * @param zoom how much larger the display draws it
 * @returns the number of cells and the gap in layout pixels
 */
export function stripCells(width: number, zoom: number): { readonly count: number; readonly gap: number } {
  const gap = Math.round(CELL_GAP * zoom);
  return { count: cellCount(width * zoom + gap, CELL_PITCH * zoom), gap: gap / zoom };
}
