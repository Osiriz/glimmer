/** The form of the weather with its location search. Thin DOM code: the rules are in `check.ts`. */

import { t } from "../../../../src/shared/i18n/translate";
import { type WeatherPlace, WeatherSearchSchema } from "../../../../src/sources/weather/model";
import { weatherSearchText } from "../../../../src/sources/weather/searchText";
import {
  type Control,
  dropdown,
  onEnter,
  statusLine,
  textInput,
} from "../../../../src/sourcekit/form/controls";
import { button, el } from "../../../../src/sourcekit/form/dom";
import { failure, type FormKit, type SourceForm } from "../../ui/formKit";
import { checkWeather, placeLabel } from "./check";

/**
 * The location search of the weather source.
 * @param kit what the form is built with
 * @returns the widget; its error line is the one under the result
 */
function placeSearch(kit: FormKit): Control {
  const status = statusLine();
  const result = dropdown(t("weather.result"), [], "", () => undefined);
  const select = result.select;
  const show = (places: readonly WeatherPlace[], chosen: number): void => {
    select.replaceChildren(
      ...places.map((place, index) =>
        el("option", { text: placeLabel(place), attrs: { value: String(index) } }),
      ),
    );
    select.disabled = places.length === 0;
    if (places.length > 0) select.selectedIndex = chosen;
  };
  let found: WeatherPlace[] = [];
  if (kit.draft.weatherPlace !== null) show([kit.draft.weatherPlace], 0);
  else show([], 0);
  select.addEventListener("change", () => {
    const place = found[select.selectedIndex];
    if (place === undefined) return;
    kit.set("weatherPlace", place);
    result.setError(null);
  });
  const query = textInput(t("weather.place"), {
    value: "",
    maxLength: 80,
    placeholder: t("weather.placePlaceholder"),
    info: { label: "weather.placeInfoLabel", texts: ["weather.placeInfo1", "weather.placeInfo2"] },
    onInput: () => {
      result.setError(null);
      kit.touched();
    },
  });
  /** The text of the search that is running. */
  let searching: string | null = null;
  const search = async (): Promise<void> => {
    const text = query.input.value.trim();
    // Enter can arrive while a search is running: the same text is not searched twice, another one replaces it.
    if (text === searching) return;
    if (text.length < 2) return status.say(t("weather.queryTooShort"));
    status.say(t("weather.searching"));
    searching = text;
    const answer = await kit.ctx.api.call("weather:search", [text]);
    if (text !== searching) return;
    searching = null;
    if (!answer.ok) return status.say(failure(answer.problem));
    const outcome = WeatherSearchSchema.safeParse(answer.value);
    if (!outcome.success) return status.say(t("web.error.refused"));
    if (!outcome.data.ok) return status.say(t(weatherSearchText(outcome.data.reason)));
    found = outcome.data.places;
    show(found, 0);
    if (found.length === 0) return status.say(t("weather.noPlaces"));
    status.say(t("weather.found", { count: found.length }));
    // The first hit is the choice until the user picks another one.
    kit.set("weatherPlace", found[0] ?? kit.draft.weatherPlace);
    result.setError(null);
  };
  onEnter(query.input, () => void search());
  const searchButton = button(t("common.search"), () => void search(), { class: "btn-secondary btn-block" });
  return {
    root: el(
      "div",
      { class: "form-row form-row--stack" },
      el("div", { class: "form-row" }, query.root, searchButton),
      result.root,
      status.root,
    ),
    setError: result.setError,
  };
}

/**
 * Build the form.
 * @param kit what it is built with
 * @returns the fields and their check
 */
export function weatherForm(kit: FormKit): SourceForm {
  return { nodes: [kit.named("place", placeSearch(kit)).root], check: () => checkWeather(kit.draft) };
}
