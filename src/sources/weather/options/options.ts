/** What the app does with the Weather form: the picked location is sent to the main process, which polls the forecast. */

import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import { weather } from "./bridge";
import { weatherCardForm } from "./form";

export const weatherActions = cardFormActions({
  mode: "weather",
  label: "Weather",
  form: weatherCardForm,
  bridge: weather,
  start: ({ weatherPlace: place }) =>
    place === null ? null : () => weather.start(place.latitude, place.longitude, place.timeZone, place.name),
});
