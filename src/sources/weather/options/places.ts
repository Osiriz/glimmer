/**
 * The result list of the Weather place search (renderer side): fills the dropdown and
 * tells which place is selected. Kept apart from options.ts so the settings can show the
 * saved place without importing the module that saves the settings (no import cycle).
 */

import { weatherLoadBtn, weatherPlaceSelect } from "./elements";
import type { WeatherPlace } from "../model";

// The last list shown; the option values are indexes into it.
let places: readonly WeatherPlace[] = [];

/**
 * Show a list of places in the dropdown, the first one selected. An empty list disables the
 * dropdown and the Load button.
 * @param list the places (the search result, or just the saved place)
 */
export function showWeatherPlaces(list: readonly WeatherPlace[]): void {
  places = list;
  weatherPlaceSelect.replaceChildren(
    ...list.map(
      (place, index) =>
        new Option(place.detail === "" ? place.name : `${place.name}, ${place.detail}`, String(index)),
    ),
  );
  weatherPlaceSelect.disabled = list.length === 0;
  weatherLoadBtn.disabled = list.length === 0;
}

/**
 * The place selected in the dropdown.
 * @returns the place, or null when the list is empty
 */
export function selectedWeatherPlace(): WeatherPlace | null {
  return places[Number(weatherPlaceSelect.value)] ?? null;
}
