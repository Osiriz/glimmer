import { beforeEach, describe, expect, it, vi } from "vitest";

const { controls, bridge } = vi.hoisted(() => {
  /** Minimal stand-in for a DOM control that can fire events. */
  class FakeControl extends EventTarget {
    value = "";
    textContent = "";
    disabled = false;
    focus = vi.fn();
  }
  return {
    controls: {
      weatherForm: new FakeControl(),
      weatherLoadBtn: new FakeControl(),
      weatherSearchBtn: new FakeControl(),
      weatherSearchInput: new FakeControl(),
      weatherStatus: new FakeControl(),
    },
    bridge: { search: vi.fn(), start: vi.fn() },
  };
});

vi.mock("./elements", () => controls);
vi.mock("./bridge", () => ({ weather: bridge }));
vi.mock("../../../renderer/elements", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../../../sourcekit/options/templateCard", () => ({
  startTemplateCard: vi.fn(() => Promise.resolve()),
  wireCardSignals: vi.fn(),
}));
vi.mock("./places", () => ({ selectedWeatherPlace: vi.fn(), showWeatherPlaces: vi.fn() }));

import { digitGroups } from "../../../testUtils";
import { logger } from "../../../renderer/elements";
import { startTemplateCard, wireCardSignals } from "../../../sourcekit/options/templateCard";
import { autoLoadWeather, loadWeather, wireWeatherControls } from "./options";
import { selectedWeatherPlace, showWeatherPlaces } from "./places";
import { weatherState } from "./state";

const berlin = {
  name: "Berlin",
  detail: "Germany",
  latitude: 52.52,
  longitude: 13.41,
  timeZone: "Europe/Berlin",
};

// Placeholder until a promise hands out its settle function.
const noop = (): void => undefined;

/** Let pending promises finish. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

wireWeatherControls();
const wiredSignals = vi.mocked(wireCardSignals).mock.calls[0];

/**
 * Press Enter in the search field.
 * @param key the key name
 * @returns the keyboard event
 */
function press(key: string): Event {
  const event = Object.assign(new Event("keydown", { cancelable: true }), { key });
  controls.weatherSearchInput.dispatchEvent(event);
  return event;
}

beforeEach(() => {
  vi.clearAllMocks();
  weatherState.place = null;
  controls.weatherSearchInput.value = "";
  controls.weatherSearchBtn.disabled = false;
  vi.mocked(selectedWeatherPlace).mockReturnValue(null);
});

describe("loadWeather", () => {
  it("starts the card for the place and remembers it once started", async () => {
    await loadWeather(berlin);
    const spec = vi.mocked(startTemplateCard).mock.calls[0]![0];
    expect(spec).toMatchObject({ mode: "weather", bridge });
    await spec.start();
    expect(bridge.start).toHaveBeenCalledWith(52.52, 13.41, "Europe/Berlin", "Berlin");
    expect(weatherState.place).toBeNull();
    spec.onStarted?.();
    expect(weatherState.place).toEqual(berlin);
    spec.setStatus("hello");
    expect(controls.weatherStatus.textContent).toBe("hello");
  });

  it("keeps the Load button disabled while no place is selected", async () => {
    await loadWeather(berlin);
    const spec = vi.mocked(startTemplateCard).mock.calls[0]![0];
    expect(spec.keepLoadButtonDisabled?.()).toBe(true);
    vi.mocked(selectedWeatherPlace).mockReturnValue(berlin);
    expect(spec.keepLoadButtonDisabled?.()).toBe(false);
  });
});

describe("autoLoadWeather", () => {
  it("starts the card for the saved place", async () => {
    weatherState.place = berlin;
    await autoLoadWeather();
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("does nothing without a saved place", async () => {
    await autoLoadWeather();
    expect(startTemplateCard).not.toHaveBeenCalled();
  });
});

describe("the form", () => {
  it("wires the card signals of the Weather bridge", () => {
    expect(wiredSignals).toEqual(["weather", bridge]);
  });

  it("starts the card for the selected place", async () => {
    vi.mocked(selectedWeatherPlace).mockReturnValue(berlin);
    const event = new Event("submit", { cancelable: true });
    controls.weatherForm.dispatchEvent(event);
    await settle();
    expect(event.defaultPrevented).toBe(true);
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("does nothing when no place is selected", async () => {
    controls.weatherForm.dispatchEvent(new Event("submit", { cancelable: true }));
    await settle();
    expect(startTemplateCard).not.toHaveBeenCalled();
  });
});

/** Click "Search". */
async function search(): Promise<void> {
  controls.weatherSearchBtn.dispatchEvent(new Event("click"));
  await settle();
}

describe("the place search", () => {
  it("lists the places found", async () => {
    controls.weatherSearchInput.value = "Berlin";
    bridge.search.mockResolvedValue({ ok: true, places: [berlin] });
    await search();
    expect(bridge.search).toHaveBeenCalledWith("Berlin");
    expect(showWeatherPlaces).toHaveBeenCalledWith([berlin]);
    expect(controls.weatherStatus.textContent).not.toBe("");
    expect(controls.weatherSearchBtn.disabled).toBe(false);
  });

  it("tells the user when nothing was found", async () => {
    controls.weatherSearchInput.value = "Nowhereville";
    bridge.search.mockResolvedValue({ ok: true, places: [] });
    await search();
    const none = controls.weatherStatus.textContent;
    bridge.search.mockResolvedValue({ ok: true, places: [berlin] });
    await search();
    expect(showWeatherPlaces).toHaveBeenCalledWith([]);
    expect(controls.weatherStatus.textContent).not.toBe(none);
  });

  it("asks for a longer term without calling the main process", async () => {
    controls.weatherSearchInput.value = "B";
    await search();
    expect(bridge.search).not.toHaveBeenCalled();
    expect(controls.weatherStatus.textContent).not.toBe("");
    expect(controls.weatherSearchInput.focus).toHaveBeenCalledTimes(1);
  });

  it("shows a failing search and logs it", async () => {
    controls.weatherSearchInput.value = "Berlin";
    bridge.search.mockRejectedValue(new Error("offline"));
    await search();
    expect(controls.weatherStatus.textContent).not.toBe("");
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(controls.weatherSearchBtn.disabled).toBe(false);
  });

  it("treats a malformed reply as a failure", async () => {
    controls.weatherSearchInput.value = "Berlin";
    bridge.search.mockResolvedValue({ ok: true, places: [{ nonsense: true }] });
    await search();
    expect(showWeatherPlaces).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("ignores a second search while one is running", async () => {
    controls.weatherSearchInput.value = "Berlin";
    controls.weatherSearchBtn.disabled = true;
    await search();
    expect(bridge.search).not.toHaveBeenCalled();
  });

  it("searches on Enter without submitting the form", async () => {
    controls.weatherSearchInput.value = "Berlin";
    bridge.search.mockResolvedValue({ ok: true, places: [berlin] });
    const event = press("Enter");
    await settle();
    expect(event.defaultPrevented).toBe(true);
    expect(bridge.search).toHaveBeenCalledTimes(1);
  });

  it("ignores other keys", async () => {
    controls.weatherSearchInput.value = "Berlin";
    const event = press("a");
    await settle();
    expect(event.defaultPrevented).toBe(false);
    expect(bridge.search).not.toHaveBeenCalled();
  });
});

describe("the place search, details", () => {
  it("disables the button and shows progress while the search runs", async () => {
    controls.weatherSearchInput.value = "Berlin";
    let answer: (value: unknown) => void = noop;
    bridge.search.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    controls.weatherSearchBtn.dispatchEvent(new Event("click"));
    await settle();
    expect(controls.weatherSearchBtn.disabled).toBe(true);
    expect(controls.weatherStatus.textContent).not.toBe("");
    answer({ ok: true, places: [berlin] });
    await settle();
    expect(controls.weatherSearchBtn.disabled).toBe(false);
  });

  it("tells how many places were found, and that none were found", async () => {
    controls.weatherSearchInput.value = "Berlin";
    bridge.search.mockResolvedValue({ ok: true, places: [] });
    await search();
    expect(controls.weatherStatus.textContent).not.toBe("");
    expect(digitGroups(controls.weatherStatus.textContent)).toEqual([]);
    bridge.search.mockResolvedValue({ ok: true, places: [berlin] });
    await search();
    expect(digitGroups(controls.weatherStatus.textContent)).toEqual(["1"]);
    bridge.search.mockResolvedValue({ ok: true, places: [berlin, berlin] });
    await search();
    expect(digitGroups(controls.weatherStatus.textContent)).toEqual(["2"]);
  });

  it("says why the main process found nothing, each reason in its own words", async () => {
    controls.weatherSearchInput.value = "Berlin";
    const texts = new Set<string | null>();
    for (const reason of ["unreachable", "rate-limited", "error"]) {
      bridge.search.mockResolvedValue({ ok: false, reason });
      await search();
      expect(controls.weatherStatus.textContent).not.toBe("");
      texts.add(controls.weatherStatus.textContent);
    }
    expect(texts.size).toBe(3);
    expect(showWeatherPlaces).not.toHaveBeenCalled();
    expect(controls.weatherSearchBtn.disabled).toBe(false);
  });

  it("shows the reason of a failing search", async () => {
    controls.weatherSearchInput.value = "Berlin";
    bridge.search.mockRejectedValue(new Error("offline"));
    await search();
    expect(controls.weatherStatus.textContent).toContain("offline");
  });
});
