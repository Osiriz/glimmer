import { beforeEach, describe, expect, it, vi } from "vitest";

const { select, loadButton } = vi.hoisted(() => ({
  select: { value: "", disabled: false, replaceChildren: vi.fn() },
  loadButton: { disabled: false },
}));

vi.mock("./elements", () => ({ weatherPlaceSelect: select, weatherLoadBtn: loadButton }));

import type { WeatherPlace } from "../model";
import { selectedWeatherPlace, showWeatherPlaces } from "./places";

/** The parts of a DOM option the module sets. */
class FakeOption {
  readonly text: string;
  readonly value: string;

  /**
   * @param text the visible text
   * @param value the option value
   */
  constructor(text: string, value: string) {
    this.text = text;
    this.value = value;
  }
}

/**
 * A place for a list.
 * @param name the place name
 * @param detail region and country, may be empty
 * @returns the place
 */
function place(name: string, detail: string): WeatherPlace {
  return { name, detail, latitude: 1, longitude: 2, timeZone: "Europe/Berlin" };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("Option", FakeOption);
  select.value = "";
  select.disabled = false;
  loadButton.disabled = false;
});

describe("showWeatherPlaces", () => {
  it("lists the places with their detail and an index as value", () => {
    showWeatherPlaces([place("Berlin", "Germany"), place("Paris", "")]);
    const options = select.replaceChildren.mock.calls[0] as FakeOption[];
    expect(options.map((o) => [o.text, o.value])).toEqual([
      ["Berlin, Germany", "0"],
      ["Paris", "1"],
    ]);
    expect(select.disabled).toBe(false);
    expect(loadButton.disabled).toBe(false);
  });

  it("disables the dropdown and the Load button for an empty list", () => {
    showWeatherPlaces([]);
    expect(select.replaceChildren).toHaveBeenCalledWith();
    expect(select.disabled).toBe(true);
    expect(loadButton.disabled).toBe(true);
  });
});

describe("selectedWeatherPlace", () => {
  it("returns the place the dropdown points at", () => {
    const list = [place("Berlin", ""), place("Paris", "")];
    showWeatherPlaces(list);
    select.value = "1";
    expect(selectedWeatherPlace()).toBe(list[1]);
  });

  it("returns null for an empty list or a value outside it", () => {
    showWeatherPlaces([]);
    expect(selectedWeatherPlace()).toBeNull();
    showWeatherPlaces([place("Berlin", "")]);
    select.value = "7";
    expect(selectedWeatherPlace()).toBeNull();
  });
});
