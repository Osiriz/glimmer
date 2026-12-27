import { expect, it } from "vitest";
import { checkWeather, placeLabel } from "./check";

it("needs a location", () => {
  expect(checkWeather(null)).toEqual({
    ok: false,
    errors: { place: "web.error.noPlace" },
  });
  const weatherPlace = {
    name: "Berlin",
    detail: "Germany",
    latitude: 52.5,
    longitude: 13.4,
    timeZone: "Europe/Berlin",
  };
  expect(checkWeather(weatherPlace)).toEqual({
    ok: true,
    patch: { weatherPlace },
    secrets: [],
  });
});

it("joins name and detail only when there is a detail", () => {
  expect(placeLabel({ name: "Berlin", detail: "Germany" })).toBe("Berlin, Germany");
  expect(placeLabel({ name: "Berlin", detail: "" })).toBe("Berlin");
});
