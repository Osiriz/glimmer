/** What the Weather form asks of the main process. */

import { cardBridge, invokeSource } from "../../../sourcekit/options/cardBridge";
import type { IpcArgs } from "../../../shared/ipc";

export const weather = {
  ...cardBridge("weather"),
  // Search places by name (the term goes to Open-Meteo); parse the answer with WeatherPlacesSchema.
  search: (query: string) => invokeSource("weather:search", query),
  // Open the template and start polling the forecast for a place (re-validated in main).
  start: (...args: IpcArgs<"weather:start">) => invokeSource("weather:start", ...args),
};
