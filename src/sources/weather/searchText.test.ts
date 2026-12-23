import { expect, it } from "vitest";
import { weatherSearchText } from "./searchText";

it("words every reason of a failed place search differently", () => {
  const keys = (["unreachable", "rate-limited", "error"] as const).map(weatherSearchText);
  expect(keys).toEqual(["weather.unreachable", "weather.rateLimited", "weather.searchFailed"]);
});
