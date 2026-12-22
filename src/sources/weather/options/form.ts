/**
 * The saved settings in the Weather form: reading and showing them. Kept apart from options.ts so the settings module
 * can use it without an import cycle (options.ts saves the settings).
 */

import { showWeatherPlaces } from "./places";
import type { WeatherSettings } from "../settings";
import { weatherState } from "./state";

/**
 * Read the settings from the form.
 * @returns the settings to save
 */
export function readWeatherSettings(): WeatherSettings {
  return { weatherPlace: weatherState.place };
}

/**
 * Show saved settings in the form.
 * @param saved the saved settings
 */
export function showWeatherSettings(saved: WeatherSettings): void {
  // The saved place is the single entry of the result list, so the form shows the active place.
  weatherState.place = saved.weatherPlace;
  showWeatherPlaces(saved.weatherPlace ? [saved.weatherPlace] : []);
}
