/** What the form of the weather may save and when it is valid. */

import type { WeatherPlace } from "../model";
import { formCheck, type FormCheck } from "../../../sourcekit/form/check";

/**
 * Check the form.
 * @param weatherPlace the picked location
 * @returns what to save, or the text when no location was picked
 */
export function checkWeather(weatherPlace: WeatherPlace | null): FormCheck {
  return formCheck({ place: weatherPlace === null ? "web.error.noPlace" : null }, { weatherPlace });
}

/**
 * The line of a location in the result list.
 * @param place the location
 * @returns the name, with the region and country when there are any
 */
export function placeLabel(place: Pick<WeatherPlace, "name" | "detail">): string {
  return place.detail === "" ? place.name : `${place.name}, ${place.detail}`;
}
