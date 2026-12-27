import { beforeEach, expect, it, vi } from "vitest";

const { bridge } = vi.hoisted(() => ({ bridge: { start: vi.fn(), setStyle: vi.fn() } }));

vi.mock("./bridge", () => ({ calendar: bridge }));
vi.mock("./elements", () => ({ calendarSection: { hidden: false } }));
vi.mock("../../../sourcekit/options/cardFormActions", () => ({ cardFormActions: vi.fn(() => "actions") }));

import { DEFAULT_SETTINGS } from "../../../shared/settings";
import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import type { CalendarEntry } from "../model";
import type { CalendarSettings } from "../settings";
import { calendarCardForm } from "./form";
import { calendarActions } from "./options";

const spec = vi.mocked(cardFormActions<keyof CalendarSettings>).mock.calls[0]![0];
const COLORS = { primary: 11, secondary: 22 };
const LIST: CalendarEntry[] = [{ id: "a".repeat(32), kind: "url", name: "Family" }];

beforeEach(() => vi.clearAllMocks());

it("belongs to the form and the bridge of the calendar and is made of the list", () => {
  expect(calendarActions).toBe("actions");
  expect(spec).toMatchObject({ mode: "calendar", bridge, content: { keys: ["calendarList"] } });
  expect(spec.form).toBe(calendarCardForm);
  expect(spec.secret).toBeUndefined();
});

it("starts and recolours the card with the colours it shows and the saved settings", async () => {
  const saved = { ...DEFAULT_SETTINGS, calendarList: LIST, calendarTheme: "light" } as const;
  await spec.start(saved, COLORS)!();
  expect(bridge.start).toHaveBeenCalledWith(LIST, 11, 22, "light");
  spec.look!.restyle(COLORS, saved);
  expect(bridge.setStyle).toHaveBeenCalledWith(11, 22, "light");
});

it("starts nothing without a calendar", () => {
  expect(spec.start({ ...DEFAULT_SETTINGS, calendarList: [] }, COLORS)).toBeNull();
});
