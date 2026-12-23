/** The IPC channels of the Weather source: the arguments the main process accepts. */

import * as z from "zod";
import { cardChannels } from "../../sourcekit/ipcSchemas";
import { WeatherPlaceSchema, WeatherSearchQuerySchema } from "./model";

export const weatherIpc = {
  ...cardChannels("weather"),
  // The search term (sent to Open-Meteo, never logged); the result list is validated again in the renderer.
  "weather:search": z.tuple([WeatherSearchQuerySchema]),
  // Latitude, longitude, time zone (IANA name) and name of the picked place.
  "weather:start": z.tuple([
    WeatherPlaceSchema.shape.latitude,
    WeatherPlaceSchema.shape.longitude,
    WeatherPlaceSchema.shape.timeZone,
    WeatherPlaceSchema.shape.name,
  ]),
} as const;
