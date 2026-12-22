/** What the Weather form remembers besides its controls. */

import type { WeatherPlace } from "../model";

export const weatherState: {
  /** The place of the card, null until one was loaded (saved). */
  place: WeatherPlace | null;
} = { place: null };
