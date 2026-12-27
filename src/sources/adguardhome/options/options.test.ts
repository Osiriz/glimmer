import { beforeEach, expect, it, vi } from "vitest";

const { bridge } = vi.hoisted(() => ({ bridge: { start: vi.fn() } }));

vi.mock("./bridge", () => ({ adguardhome: bridge }));
vi.mock("./elements", () => ({ adguardhomeSection: { hidden: false } }));
vi.mock("../../../sourcekit/options/cardFormActions", () => ({ cardFormActions: vi.fn(() => "actions") }));

import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import { adguardhomeCardForm } from "./form";
import { adguardhomeActions } from "./options";

const spec = vi.mocked(cardFormActions<"adguardhomeUrl">).mock.calls[0]![0];
const COLORS = { primary: 11, secondary: 22 };

beforeEach(() => vi.clearAllMocks());

it("belongs to the form and the bridge of AdGuard Home", () => {
  expect(adguardhomeActions).toBe("actions");
  expect(spec).toMatchObject({ mode: "adguardhome", secret: { store: bridge, required: false }, bridge });
  expect(spec.form).toBe(adguardhomeCardForm);
  expect(spec.secret!.status.safeParse({ hasKey: true, encryptionAvailable: true }).success).toBe(true);
});

it("starts the card with the saved setting", async () => {
  await spec.start({ adguardhomeUrl: "192.168.1.2:3000/login.html" }, COLORS)!();
  expect(bridge.start).toHaveBeenCalledWith("http://192.168.1.2:3000");
});

it("starts nothing without a usable setting", () => {
  expect(spec.start({ adguardhomeUrl: "ftp://x" }, COLORS)).toBeNull();
  expect(spec.start({ adguardhomeUrl: "" }, COLORS)).toBeNull();
});
