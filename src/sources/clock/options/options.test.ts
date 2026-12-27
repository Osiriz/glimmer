import { beforeEach, expect, it, vi } from "vitest";

const { bridge } = vi.hoisted(() => ({ bridge: { start: vi.fn(), setStyle: vi.fn() } }));

vi.mock("./bridge", () => ({ clock: bridge }));
vi.mock("./elements", () => ({ clockSection: { hidden: false } }));
vi.mock("../../../sourcekit/options/cardFormActions", () => ({ cardFormActions: vi.fn(() => "actions") }));

import { DEFAULT_SETTINGS } from "../../../shared/settings";
import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import type { ClockSettings } from "../settings";
import { clockCardForm } from "./form";
import { clockActions } from "./options";

const spec = vi.mocked(cardFormActions<keyof ClockSettings>).mock.calls[0]![0];
const COLORS = { primary: 11, secondary: 22 };

beforeEach(() => vi.clearAllMocks());

it("belongs to the form and the bridge of the Clock and keeps no secret", () => {
  expect(clockActions).toBe("actions");
  expect(spec).toMatchObject({ mode: "clock", bridge });
  expect(spec.form).toBe(clockCardForm);
  expect(spec.secret).toBeUndefined();
});

it("starts and recolours the card with the colours it shows and its variant", async () => {
  const saved = { ...DEFAULT_SETTINGS, clockMinimal: true };
  await spec.start(saved, COLORS)!();
  expect(bridge.start).toHaveBeenCalledWith(11, 22, true);
  spec.look!.restyle(COLORS, saved);
  expect(bridge.setStyle).toHaveBeenCalledWith(11, 22, true);
});
