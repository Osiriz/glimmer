/** The texts of the Weather source in the four languages; the title of the source is `mode.weather`. See docs/i18n.md. */

import { defineTexts } from "../../sourcekit/texts";

export const weatherTexts = defineTexts({
  en: {
    "mode.weather": "Weather",
    "weather.place": "Location",
    "weather.placePlaceholder": "London",
    "weather.placeInfoLabel": "About the location",
    "weather.placeInfo1":
      "Type a city or town and click **Search**, then pick the right entry (town, region, country) under **Result** and click **Load**.",
    "weather.placeInfo2":
      "The forecast comes from Open-Meteo. Only the rounded coordinates of the location are sent.",
    "weather.result": "Result",
    "weather.queryTooShort": "Enter at least 2 characters.",
    "weather.searching": "Searching…",
    "weather.noPlaces": "No locations found.",
    "weather.found": "{count} found. Pick one and click Load.",
  },
  de: {
    "mode.weather": "Wetter",
    "weather.place": "Ort",
    "weather.placePlaceholder": "Berlin",
    "weather.placeInfoLabel": "Info zum Ort",
    "weather.placeInfo1":
      "Den Namen eines Ortes eingeben und auf **Suchen** klicken, dann unter **Ergebnis** den passenden Eintrag (Ort, Region, Land) auswählen und auf **Laden** klicken.",
    "weather.placeInfo2":
      "Die Vorhersage stammt von Open-Meteo. Gesendet werden nur die gerundeten Koordinaten des Ortes.",
    "weather.result": "Ergebnis",
    "weather.queryTooShort": "Mindestens 2 Zeichen eingeben.",
    "weather.searching": "Suche läuft…",
    "weather.noPlaces": "Keine Orte gefunden.",
    "weather.found": "Treffer: {count}. Einen auswählen und auf „Laden“ klicken.",
  },
  fr: {
    "mode.weather": "Météo",
    "weather.place": "Lieu",
    "weather.placePlaceholder": "Paris",
    "weather.placeInfoLabel": "À propos du lieu",
    "weather.placeInfo1":
      "Saisissez le nom d'une ville et cliquez sur **Rechercher**, puis choisissez la bonne entrée (ville, région, pays) sous **Résultat** et cliquez sur **Charger**.",
    "weather.placeInfo2":
      "Les prévisions proviennent d'Open-Meteo. Seules les coordonnées arrondies du lieu sont envoyées.",
    "weather.result": "Résultat",
    "weather.queryTooShort": "Saisissez au moins 2\u00A0caractères.",
    "weather.searching": "Recherche en cours…",
    "weather.noPlaces": "Aucun lieu trouvé.",
    "weather.found": "Résultats\u00A0: {count}. Choisissez-en un et cliquez sur «\u00A0Charger\u00A0».",
  },
  es: {
    "mode.weather": "Clima",
    "weather.place": "Ubicación",
    "weather.placePlaceholder": "Madrid",
    "weather.placeInfoLabel": "Acerca de la ubicación",
    "weather.placeInfo1":
      "Escribe el nombre de una ciudad y haz clic en **Buscar**; luego elige la entrada correcta (ciudad, región, país) en **Resultado** y haz clic en **Cargar**.",
    "weather.placeInfo2":
      "El pronóstico procede de Open-Meteo. Solo se envían las coordenadas redondeadas de la ubicación.",
    "weather.result": "Resultado",
    "weather.queryTooShort": "Escribe al menos 2 caracteres.",
    "weather.searching": "Buscando…",
    "weather.noPlaces": "No se encontró ninguna ubicación.",
    "weather.found": "Resultados: {count}. Elige uno y haz clic en «Cargar».",
  },
});
