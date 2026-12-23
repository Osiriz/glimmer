/** The texts of a place search that failed, for the form of the app and the page of the server. */

import type { MessageKey } from "../../shared/i18n/messages";
import type { WeatherSearchFailure } from "./model";

const SEARCH_TEXTS: Readonly<Record<WeatherSearchFailure, MessageKey>> = {
  unreachable: "weather.unreachable",
  "rate-limited": "weather.rateLimited",
  error: "weather.searchFailed",
};

/**
 * The text for a place search that failed.
 * @param reason the reason the main process gave
 * @returns the catalogue key
 */
export function weatherSearchText(reason: WeatherSearchFailure): MessageKey {
  return SEARCH_TEXTS[reason];
}
