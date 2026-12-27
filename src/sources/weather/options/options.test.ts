import { beforeEach, expect, it, vi } from "vitest";

const { bridge } = vi.hoisted(() => ({ bridge: { start: vi.fn() } }));

vi.mock("./bridge", () => ({ weather: bridge }));
vi.mock("./elements", () => ({ weatherSection: { hidden: false } }));
vi.mock("../../../sourcekit/options/cardFormActions", () => ({ cardFormActions: vi.fn(() => "actions") }));

import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import { weatherCardForm } from "./form";
import { weatherActions } from "./options";

const spec = vi.mocked(cardFormActions<"weatherPlace">).mock.calls[0]![0];
const COLORS = { primary: 11, secondary: 22 };

beforeEach(() => vi.clearAllMocks());

it("belongs to the form and the bridge of the weather and keeps no secret", () => {
  expect(weatherActions).toBe("actions");
  expect(spec).toMatchObject({ mode: "weather", bridge });
  expect(spec.form).toBe(weatherCardForm);
  expect(spec.secret).toBeUndefined();
});

it("starts the card with the saved location", async () => {
  const weatherPlace = {
    name: "Berlin",
    latitude: 52.5,
    longitude: 13.4,
    timeZone: "Europe/Berlin",
    detail: "Germany",
  };
  await spec.start({ weatherPlace }, COLORS)!();
  expect(bridge.start).toHaveBeenCalledWith(52.5, 13.4, "Europe/Berlin", "Berlin");
});

it("starts nothing without a location", () => {
  expect(spec.start({ weatherPlace: null }, COLORS)).toBeNull();
});
