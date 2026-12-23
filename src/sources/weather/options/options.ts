/**
 * Weather content mode (renderer side): the place search form, starting and
 * stopping the template view, and capturing its frames for the display.
 *
 * No credentials are involved: the places and the forecast come from the free
 * Open-Meteo APIs. The user searches a place by name, picks a result and loads it. The
 * picked place is a setting (localStorage) and is passed to the main process on every
 * start, which validates it again. The card
 * itself is rendered by the template view in the main process; this module
 * captures its frames whenever the template reports that it painted a new card
 * (no polling).
 */

import { t } from "../../../shared/i18n/translate";
import { logger } from "../../../renderer/elements";
import { weather } from "./bridge";
import { weatherForm, weatherLoadBtn, weatherSearchBtn, weatherSearchInput, weatherStatus } from "./elements";
import { ipcErrorMessage } from "../../../renderer/ipcErrors";
import { startTemplateCard, wireCardSignals } from "../../../sourcekit/options/templateCard";
import { selectedWeatherPlace, showWeatherPlaces } from "./places";
import { WeatherSearchQuerySchema, WeatherSearchSchema } from "../model";
import type { WeatherPlace } from "../model";
import { weatherSearchText } from "../searchText";
import { weatherState } from "./state";

/**
 * Show a line below the Weather form.
 * @param text the status text ("" clears it)
 */
function setStatus(text: string): void {
  weatherStatus.textContent = text;
}

/**
 * Search the places for the typed name and show them in the dropdown. The term goes to the
 * main process (and from there to Open-Meteo); it is not logged.
 */
async function searchWeatherPlaces(): Promise<void> {
  // Enter can arrive while a search is running.
  if (weatherSearchBtn.disabled) return;
  const query = WeatherSearchQuerySchema.safeParse(weatherSearchInput.value);
  if (!query.success) {
    setStatus(t("weather.queryTooShort"));
    weatherSearchInput.focus();
    return;
  }
  weatherSearchBtn.disabled = true;
  setStatus(t("weather.searching"));
  try {
    const answer = WeatherSearchSchema.parse(await weather.search(query.data));
    if (!answer.ok) {
      setStatus(t(weatherSearchText(answer.reason)));
      return;
    }
    const found = answer.places;
    showWeatherPlaces(found);
    setStatus(found.length === 0 ? t("weather.noPlaces") : t("weather.found", { count: found.length }));
  } catch (error) {
    setStatus(ipcErrorMessage(error));
    logger.warn(`Weather place search failed: ${ipcErrorMessage(error)}`);
  } finally {
    weatherSearchBtn.disabled = false;
  }
}

/**
 * Open the template view and start polling the forecast. The first card arrives
 * later; its "painted" signal triggers the capture.
 * @param place the place (from a search result or the saved settings)
 */
export async function loadWeather(place: WeatherPlace): Promise<void> {
  await startTemplateCard({
    mode: "weather",
    label: "Weather",
    bridge: weather,
    loadButton: weatherLoadBtn,
    setStatus,
    start: () => weather.start(place.latitude, place.longitude, place.timeZone, place.name),
    onStarted: () => {
      weatherState.place = place;
    },
    keepLoadButtonDisabled: () => selectedWeatherPlace() === null,
  });
}

/**
 * Start the card from the saved place, if there is one
 * (used when the mode is selected and after the display connected).
 */
export async function autoLoadWeather(): Promise<void> {
  if (weatherState.place) await loadWeather(weatherState.place);
}

/**
 * Handle the form submit: start the card for the selected place.
 * @param event the submit event (prevented by default)
 */
async function submitWeatherForm(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  const place = selectedWeatherPlace();
  if (place) await loadWeather(place);
}

/** Wire the Weather form and the "card painted" signal of the template view. */
export function wireWeatherControls(): void {
  weatherForm.addEventListener("submit", (event) => void submitWeatherForm(event));
  weatherSearchBtn.addEventListener("click", () => void searchWeatherPlaces());
  // Enter searches (it must not submit the form: nothing is selected yet).
  weatherSearchInput.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    void searchWeatherPlaces();
  });
  wireCardSignals("weather", weather);
}
