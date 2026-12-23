/**
 * The one form in which a picture of a third party (an avatar, a cover) reaches a card page. Free of Electron/DOM access.
 */

import * as z from "zod";

/** Longest image data URL: the image cache accepts 2 MiB, base64 makes that about 2.8 million characters. */
export const MAX_IMAGE_DATA_LENGTH = 3_000_000;

/**
 * An image on the card: nothing, or a base64 data URL of a raster format (never SVG, never another scheme).
 */
export const CardImage = z
  .string()
  .max(MAX_IMAGE_DATA_LENGTH)
  .regex(/^(?:data:image\/(?:jpeg|png|gif|webp);base64,[A-Za-z0-9+/]*={0,2})?$/);
