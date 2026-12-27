/**
 * The "Refresh Rate" box of the Content Source card. It takes the intervals from the sources like the polling services
 * do, so the text on the screen cannot drift away from what the app does.
 */

import { t } from "../i18n/translate";
import { LOOP_INTERVAL_MS } from "./intervals";
import { SOURCES } from "../../sources/registry";
import type { SourceRefresh } from "../../sourcekit/sourceDescriptor";
import { cardOf } from "../../sources/customapi/ownCards";
import type { OwnCard } from "../../sources/customapi/ownCards";
import { cardSource } from "../settings";
import type { ScreenModeSetting } from "../settings";

/** The Refresh Rate box: a caption and the interval. */
export interface RefreshInfo {
  readonly label: string;
  readonly value: string;
}

/**
 * An interval split into a number and a unit: whole minutes from one minute on, else seconds.
 * @param ms the interval in milliseconds
 * @returns the number and its unit
 */
function split(ms: number): { readonly amount: number; readonly unit: "s" | "min" } {
  return ms >= 60_000 && ms % 60_000 === 0
    ? { amount: ms / 60_000, unit: "min" }
    : { amount: Math.round(ms / 1000), unit: "s" };
}

/**
 * An interval as text.
 * @param ms the interval in milliseconds
 * @returns for example "2 s", "3 min" or "90 s"
 */
export function formatInterval(ms: number): string {
  const { amount, unit } = split(ms);
  return `${amount} ${unit}`;
}

/**
 * Two intervals as one range.
 * @param shortMs the shorter interval in milliseconds
 * @param longMs the longer interval in milliseconds
 * @returns for example "2–10 min" (the unit is written once when both have the same)
 */
export function formatIntervalRange(shortMs: number, longMs: number): string {
  const first = split(shortMs);
  const second = split(longMs);
  return first.unit === second.unit
    ? `${first.amount}–${second.amount} ${first.unit}`
    : `${formatInterval(shortMs)}–${formatInterval(longMs)}`;
}

/**
 * What the Refresh Rate box says for a content source.
 * @param mode the content source
 * @param cards the own cards, each with an interval of its own
 * @param galleryDurationSec the gallery's time per image in seconds
 * @returns the caption and the interval: the time to the next image for the gallery, the polling
 *   interval of a source that asks a server, the render interval of the rest
 */
export function describeRefresh(
  mode: ScreenModeSetting,
  cards: readonly OwnCard[],
  galleryDurationSec: number,
): RefreshInfo {
  if (mode === "gallery") {
    return {
      label: t("refresh.nextImage"),
      value: t("refresh.every", { interval: formatInterval(galleryDurationSec * 1000) }),
    };
  }
  const source = cardSource(mode);
  const own = cardOf(cards, mode);
  const { everyMs, live }: SourceRefresh =
    own !== undefined
      ? { everyMs: own.setup.intervalS * 1000, live: false }
      : source !== null
        ? SOURCES[source].refresh
        : { everyMs: LOOP_INTERVAL_MS, live: false };
  const interval = typeof everyMs === "number" ? formatInterval(everyMs) : formatIntervalRange(...everyMs);
  return { label: t("refresh.label"), value: t(live ? "refresh.live" : "refresh.every", { interval }) };
}
