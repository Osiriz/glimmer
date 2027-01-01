import { beforeEach, describe, expect, it, vi } from "vitest";

const { bridge } = vi.hoisted(() => ({
  bridge: { start: vi.fn(), setStyle: vi.fn(), setLayout: vi.fn(), setHistory: vi.fn() },
}));

vi.mock("./bridge", () => ({ beszel: bridge }));
vi.mock("./elements", () => ({ beszelSection: { hidden: false } }));
vi.mock("../../../sourcekit/options/cardFormActions", () => ({ cardFormActions: vi.fn(() => "actions") }));

import { isMessageKey } from "../../../shared/i18n/messages";
import { DEFAULT_SETTINGS } from "../../../shared/settings";
import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import type { BeszelSettings } from "../settings";
import { beszelCardForm } from "./form";
import { beszelActions } from "./options";

const spec = vi.mocked(cardFormActions<keyof BeszelSettings>).mock.calls[0]![0];
const COLORS = { primary: 11, secondary: 22 };

const saved = (patch: Partial<BeszelSettings> = {}): BeszelSettings => ({
  ...DEFAULT_SETTINGS,
  beszelUrl: "http://hub.example:8090",
  beszelSystem: "abc123",
  beszelTheme: "light",
  beszelLayout: ["ram", "systems"],
  beszelHistory: false,
  ...patch,
});

beforeEach(() => vi.clearAllMocks());

it("belongs to the form and the bridge of Beszel, with a login it needs", () => {
  expect(beszelActions).toBe("actions");
  expect(spec).toMatchObject({ mode: "beszel", bridge, secret: { store: bridge, required: true } });
  expect(spec.form).toBe(beszelCardForm);
  expect(spec.secret!.status.safeParse({ hasKey: true, encryptionAvailable: true }).success).toBe(true);
  expect(spec.content!.keys).toEqual(["beszelSystem"]);
  expect([spec.secret!.removed, spec.content!.empty].every((key) => isMessageKey(key!))).toBe(true);
});

it("starts and recolours the card with the colours it shows and the saved settings", async () => {
  await spec.start(saved(), COLORS)!();
  expect(bridge.start).toHaveBeenCalledWith(
    "http://hub.example:8090",
    "abc123",
    11,
    22,
    "light",
    ["ram", "systems"],
    false,
  );
  spec.look!.restyle(COLORS, saved());
  expect(bridge.setStyle).toHaveBeenCalledWith(11, 22, "light");
});

it.each([
  ["no server is picked", { beszelSystem: "" }],
  ["the address is unusable", { beszelUrl: "ftp://x" }],
])("starts nothing when %s", (_name, patch) => {
  expect(spec.start(saved(patch), COLORS)).toBeNull();
});

describe("a changed setting", () => {
  it("reaches the running card when it is the cards or the graphs", () => {
    spec.apply!({ beszelLayout: ["gpu"] });
    expect(bridge.setLayout).toHaveBeenCalledWith(["gpu"]);
    expect(bridge.setHistory).not.toHaveBeenCalled();
    spec.apply!({ beszelHistory: false });
    expect(bridge.setHistory).toHaveBeenCalledWith(false);
    expect(bridge.setLayout).toHaveBeenCalledTimes(1);
  });
});
