/** What the app does with the Weather form: the picked location is sent to the main process, which polls the forecast. */

import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import { weatherStart } from "../start";
import { weather } from "./bridge";
import { weatherCardForm } from "./form";

export const weatherActions = cardFormActions({
  mode: "weather",
  label: "Weather",
  form: weatherCardForm,
  bridge: weather,
  start: (saved) => {
    const args = weatherStart(saved);
    return args === null ? null : () => weather.start(...args);
  },
});
