/** Pure view model for the content-mode dependent parts of the UI. */

import { cardSource, screenModeTitle } from "../shared/settings";
import type { ScreenModeSetting } from "../shared/settings";
import type { OwnName } from "../sources/customapi/ownCards";

/** The texts that change with the content mode. */
export interface ScreenModeView {
  readonly title: string;
  readonly footerLabel: string;
}

/**
 * Best-effort host extraction for the preview footer label.
 * @param value the URL string to parse
 * @returns the host, or null when the value is not a valid URL
 */
export function tryHost(value: string): string | null {
  try {
    return new URL(value.trim()).host;
  } catch {
    return null;
  }
}

/**
 * Modes whose content is a page captured for the display (the website and the
 * template views, both offscreen), as opposed to drawn scenes.
 * @param mode the content mode
 * @returns true for "website" and every template mode
 */
export function isViewMode(mode: ScreenModeSetting): boolean {
  return mode === "website" || cardSource(mode) !== null;
}

/**
 * What the footer of the preview says.
 * @param mode the active content mode
 * @param websiteUrl the current text of the URL input
 * @param galleryPath the selected gallery folder ("" when none)
 * @returns the host of the website, the folder of the gallery, null for a card, else a dash
 */
function footerLabel(mode: ScreenModeSetting, websiteUrl: string, galleryPath: string): string | null {
  if (cardSource(mode) !== null) return null;
  if (mode === "website") return tryHost(websiteUrl) ?? "—";
  return mode === "gallery" && galleryPath !== "" ? galleryPath : "—";
}

/**
 * Derive the mode-dependent texts.
 * @param mode the active content mode
 * @param names the names of the own cards
 * @param websiteUrl the current text of the URL input
 * @param galleryPath the selected gallery folder ("" when none)
 * @returns the preview title and the footer label
 */
export function presentScreenMode(
  mode: ScreenModeSetting,
  names: readonly OwnName[],
  websiteUrl: string,
  galleryPath: string,
): ScreenModeView {
  const title = screenModeTitle(mode, names);
  return { title, footerLabel: footerLabel(mode, websiteUrl, galleryPath) ?? title };
}
