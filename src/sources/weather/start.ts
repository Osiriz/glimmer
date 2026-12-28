/** What the Weather card starts with, worked out from the saved settings: the same in the app and on the server (D116). */

import type { IpcArgs } from "../../shared/ipc";
import type { WeatherSettings } from "./settings";

/**
 * The arguments that start the card.
 * @param saved the saved settings
 * @returns the arguments of `weather:start`, null while no place is chosen
 */
export function weatherStart(saved: Pick<WeatherSettings, "weatherPlace">): IpcArgs<"weather:start"> | null {
  const place = saved.weatherPlace;
  return place === null ? null : [place.latitude, place.longitude, place.timeZone, place.name];
}
