import { beforeEach, expect, it, vi } from "vitest";

const { bridge } = vi.hoisted(() => ({ bridge: { start: vi.fn(), setStyle: vi.fn() } }));

vi.mock("./bridge", () => ({ uptimekuma: bridge }));
vi.mock("./elements", () => ({ uptimekumaSection: { hidden: false } }));
vi.mock("../../../sourcekit/options/cardFormActions", () => ({ cardFormActions: vi.fn(() => "actions") }));

import { DEFAULT_SETTINGS } from "../../../shared/settings";
import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import type { UptimekumaSettings } from "../settings";
import { uptimekumaCardForm } from "./form";
import { uptimekumaActions } from "./options";

const spec = vi.mocked(cardFormActions<keyof UptimekumaSettings>).mock.calls[0]![0];
const COLORS = { primary: 11, secondary: 22 };

beforeEach(() => vi.clearAllMocks());

it("belongs to the form and the bridge of Uptime Kuma and keeps no secret", () => {
  expect(uptimekumaActions).toBe("actions");
  expect(spec).toMatchObject({ mode: "uptimekuma", bridge });
  expect(spec.form).toBe(uptimekumaCardForm);
  expect(spec.secret).toBeUndefined();
});

it("starts and recolours the card with the colours it shows and its theme", async () => {
  const url = "http://192.168.1.10:3001/status/home";
  const saved = { ...DEFAULT_SETTINGS, uptimekumaUrl: url, uptimekumaTheme: "light" } as const;
  await spec.start(saved, COLORS)!();
  expect(bridge.start).toHaveBeenCalledWith(url, 11, 22, "light");
  spec.look!.restyle(COLORS, saved);
  expect(bridge.setStyle).toHaveBeenCalledWith(11, 22, "light");
});

it.each(["", "http://192.168.1.10:3001/dashboard"])("starts nothing for the address %j", (uptimekumaUrl) => {
  expect(spec.start({ ...DEFAULT_SETTINGS, uptimekumaUrl }, COLORS)).toBeNull();
});
