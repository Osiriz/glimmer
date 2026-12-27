/** What the form of the weather may send and when it is valid. */

import type { AppSettings } from "../../../../src/shared/settings";
import type { WeatherPlace } from "../../../../src/sources/weather/model";
import { formCheck, type FormCheck, pick } from "../../../../src/sourcekit/form/check";

/**
 * Check the form.
 * @param draft the settings of the controls
 * @returns what to send, or the text when no location was picked
 */
export function checkWeather(draft: AppSettings): FormCheck {
  return formCheck(
    { place: draft.weatherPlace === null ? "web.error.noPlace" : null },
    pick(draft, ["weatherPlace"]),
  );
}

/**
 * The line of a location in the result list.
 * @param place the location
 * @returns the name, with the region and country when there are any
 */
export function placeLabel(place: Pick<WeatherPlace, "name" | "detail">): string {
  return place.detail === "" ? place.name : `${place.name}, ${place.detail}`;
}
