/** What the app and the server need to know about the Weather source: its page, settings and when it is set up. */

import type { SourceDescriptor } from "../../sourcekit/sourceDescriptor";
import { WEATHER_POLL_INTERVAL_MS } from "./intervals";
import { WeatherCardSchema } from "./model";

export const weatherSource = {
  templateDir: "weather",
  cardSchema: WeatherCardSchema,
  settingKeys: ["weatherPlace"],
  refresh: { everyMs: WEATHER_POLL_INTERVAL_MS, live: false },
  followsAppColors: false,
  secret: null,
  ready: (settings) => settings.weatherPlace !== null,
} as const satisfies SourceDescriptor;
