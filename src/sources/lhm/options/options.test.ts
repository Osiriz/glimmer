import { beforeEach, describe, expect, it, vi } from "vitest";

const { bridge } = vi.hoisted(() => ({
  bridge: { start: vi.fn(), setStyle: vi.fn(), setLayout: vi.fn(), setHistory: vi.fn() },
}));

vi.mock("./bridge", () => ({ lhm: bridge }));
vi.mock("./elements", () => ({ lhmSection: { hidden: false } }));
vi.mock("../../../sourcekit/options/cardFormActions", () => ({ cardFormActions: vi.fn(() => "actions") }));

import { DEFAULT_SETTINGS } from "../../../shared/settings";
import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import type { LhmSettings } from "../settings";
import { isLhmOffered, lhmCardForm } from "./form";
import { lhmActions } from "./options";

const spec = vi.mocked(cardFormActions<keyof LhmSettings>).mock.calls[0]![0];
const COLORS = { primary: 11, secondary: 22 };
const SAVED = {
  ...DEFAULT_SETTINGS,
  lhmConfigured: true,
  lhmHost: "192.168.1.20",
  lhmPort: 9000,
  lhmTheme: "light",
  lhmLayout: ["ram", "cpu"],
  lhmHistory: true,
} as const satisfies Partial<LhmSettings>;

// The saved settings with an own copy of the cards.
const saved = (patch: Partial<LhmSettings> = {}) => ({ ...SAVED, lhmLayout: [...SAVED.lhmLayout], ...patch });

beforeEach(() => vi.clearAllMocks());

it("belongs to the form and the bridge of LibreHardwareMonitor, with a login it can do without", () => {
  expect(lhmActions).toBe("actions");
  expect(spec).toMatchObject({ mode: "lhm", bridge, secret: { store: bridge, required: false } });
  expect(spec.form).toBe(lhmCardForm);
  expect(spec.secret!.status.safeParse({ hasKey: true, encryptionAvailable: true }).success).toBe(true);
});

it("starts and recolours the card with the colours it shows and the saved settings", async () => {
  await spec.start(saved(), COLORS)!();
  expect(bridge.start).toHaveBeenCalledWith("192.168.1.20", 9000, 11, 22, "light", ["ram", "cpu"], true);
  spec.look!.restyle(COLORS, saved());
  expect(bridge.setStyle).toHaveBeenCalledWith(11, 22, "light");
});

it.each([
  ["it was never loaded", { lhmConfigured: false }],
  ["the address is unusable", { lhmHost: "a b" }],
])("starts nothing when %s", (_name, patch) => {
  expect(spec.start(saved(patch), COLORS)).toBeNull();
});

describe("a changed setting", () => {
  it("reaches the running card when it is the cards or the graphs", () => {
    spec.apply!({ lhmLayout: ["gpu"] });
    expect(bridge.setLayout).toHaveBeenCalledWith(["gpu"]);
    expect(bridge.setHistory).not.toHaveBeenCalled();
    spec.apply!({ lhmHistory: false });
    expect(bridge.setHistory).toHaveBeenCalledWith(false);
    expect(bridge.setLayout).toHaveBeenCalledTimes(1);
  });
});

it("is offered once it was loaded", () => {
  const read = vi.spyOn(lhmCardForm, "read");
  expect(isLhmOffered()).toBe(false);
  read.mockReturnValue({ lhmConfigured: false });
  expect(isLhmOffered()).toBe(false);
  read.mockReturnValue({ lhmConfigured: true });
  expect(isLhmOffered()).toBe(true);
});
