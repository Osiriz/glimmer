/**
 * How a card page is scaled to the display (D56). The card layouts are drawn for the 3.5" panel (320x480 in
 * portrait, 480x320 in landscape). A bigger panel (5": 480x800) shows the same layout enlarged by
 * the ratio of the short sides, so text, spacing and the proportions of the cards stay those of the 3.5". The
 * long side is then a little longer than the layout expects (11 to 14 %); that extra length is handed to the
 * layout, which spreads it over its cards. A display closer to a square than the 3.5" is enlarged by the ratio of the
 * long sides instead, so that nothing is cut off. A display with a short side of 600 pixels or more is physically bigger
 * than the 3.5" as well: it is enlarged less, so that it shows more (400 layout pixels instead of 320 on the short
 * side, D102) and the text is still about as large as on the 3.5" or larger. A 1 px line would be cut down to 1 device pixel by the browser at a
 * zoom of 1.5 and look thinner than on the 3.5"; the scale therefore also gives the width the layout
 * uses for its hairlines.
 */

/** The short side of the display the layouts are drawn for (the 3.5" panel), in pixels. */
export const BASE_SHORT_SIDE = 320;

/** The long side of the display the layouts are drawn for (the 3.5" panel), in pixels. */
export const BASE_LONG_SIDE = 480;

/** From this short side on, in pixels, a display gets the roomier layout. */
export const ROOMY_FROM_SHORT_SIDE = 600;

/** The layout pixels on the short side of such a display. */
export const ROOMY_SHORT_SIDE = 400;

/** The scale of a page. */
export interface DisplayScale {
  /** The factor the page is enlarged by (1 for the 3.5" panel; never below 1). */
  readonly zoom: number;
  /** In portrait: how many layout pixels the page is higher than the 3.5" layout (0 in landscape and for the 3.5"). */
  readonly extraHeight: number;
  /** The width in layout pixels of a hairline (a border): 1 at zoom 1, else a whole number of device pixels. */
  readonly hairline: number;
}

/**
 * Whether the page is upright or square and lower than the layouts are drawn for (400x400): there the
 * cards leave optional parts out. Such a page is never enlarged, so this is the media query
 * `(orientation: portrait) and (max-height: 479px)` of the style sheets. Landscape (480x320) is not meant.
 * @param width the width of the page in pixels
 * @param height the height of the page in pixels
 * @returns true when the optional parts have no room
 */
export function isLowUprightPage(width: number, height: number): boolean {
  return height >= width && height < BASE_LONG_SIDE;
}

/** No scaling: the 3.5" layout as drawn. */
const UNSCALED: DisplayScale = { zoom: 1, extraHeight: 0, hairline: 1 };

/** Added to a hairline of whole device pixels so that rounding errors never cut it down by one pixel. */
const HAIRLINE_MARGIN = 0.01;

/**
 * The scale for a page of the given size.
 * @param width the width of the page in pixels
 * @param height the height of the page in pixels
 * @returns the zoom, the hairline width and, in portrait, the extra height in layout pixels; no scaling for a size that is not usable
 */
export function displayScale(width: number, height: number): DisplayScale {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return UNSCALED;
  const [short, long] = width < height ? [width, height] : [height, width];
  // A square display is as wide as the layout needs, but not as high: there the long side sets the limit.
  const shortSide = short >= ROOMY_FROM_SHORT_SIDE ? ROOMY_SHORT_SIDE : BASE_SHORT_SIDE;
  const zoom = Math.max(1, Math.min(short / shortSide, long / BASE_LONG_SIDE));
  const hairline = zoom === 1 ? 1 : (Math.round(zoom) + HAIRLINE_MARGIN) / zoom;
  if (height <= width) return { zoom, extraHeight: 0, hairline };
  return { zoom, extraHeight: Math.max(0, height / zoom - BASE_LONG_SIDE), hairline };
}
