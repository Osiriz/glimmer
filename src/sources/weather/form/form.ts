/** The form of the weather with its location search, for the app window and the page of the server. Thin DOM code: the rules are in `check.ts`. */

import { t } from "../../../shared/i18n/translate";
import { dropdown, onEnter, statusLine, textInput } from "../../../sourcekit/form/controls";
import { button, el } from "../../../sourcekit/form/dom";
import type { FormParts, SourceForm } from "../../../sourcekit/form/formParts";
import { type WeatherPlace, WeatherSearchQuerySchema, WeatherSearchSchema } from "../model";
import { weatherSearchText } from "../searchText";
import { checkWeather, placeLabel } from "./check";

/**
 * Build the form. The picked location is saved when the form is loaded, like something typed.
 * @param parts what it is built with
 * @returns the fields and their check
 */
export function weatherForm(parts: FormParts): SourceForm {
  const status = statusLine();
  const result = parts.named(
    "place",
    dropdown(t("weather.result"), [], "", () => undefined),
  );
  const { select } = result;
  let places: readonly WeatherPlace[] = [];
  // The first one is the choice until the user picks another one.
  const show = (found: readonly WeatherPlace[]): void => {
    places = found;
    select.replaceChildren(
      ...found.map((place, index) =>
        el("option", { text: placeLabel(place), attrs: { value: String(index) } }),
      ),
    );
    select.disabled = found.length === 0;
  };
  show(parts.draft.weatherPlace === null ? [] : [parts.draft.weatherPlace]);
  select.addEventListener("change", () => parts.touched());
  const query = textInput(t("weather.place"), {
    value: "",
    maxLength: 80,
    placeholder: t("weather.placePlaceholder"),
    info: { label: "weather.placeInfoLabel", texts: ["weather.placeInfo1", "weather.placeInfo2"] },
    onInput: () => {
      result.setError(null);
      parts.touched();
    },
  });
  /** The text of the search that is running. */
  let searching: string | null = null;
  const search = async (): Promise<void> => {
    const typed = WeatherSearchQuerySchema.safeParse(query.input.value);
    if (!typed.success) return status.say(t("weather.queryTooShort"));
    const text = typed.data;
    // Enter can arrive while a search is running: the same text is not searched twice, another one replaces it.
    if (text === searching) return;
    searching = text;
    status.say(t("weather.searching"));
    const answer = await parts.ask("weather:search", [text], WeatherSearchSchema);
    if (text !== searching) return;
    searching = null;
    if (!answer.ok) return status.say(answer.text);
    if (!answer.value.ok) return status.say(t(weatherSearchText(answer.value.reason)));
    const found = answer.value.places;
    show(found);
    status.say(found.length === 0 ? t("weather.noPlaces") : t("weather.found", { count: found.length }));
  };
  onEnter(query.input, () => void search());
  const searchButton = button(t("common.search"), () => void search(), { class: "btn-secondary btn-block" });
  return {
    nodes: [el("div", { class: "form-row" }, query.root, searchButton), result.root, status.root],
    check: () => checkWeather(places[select.selectedIndex] ?? null),
  };
}
