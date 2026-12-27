import { beforeEach, expect, it, vi } from "vitest";

const { bridge } = vi.hoisted(() => ({ bridge: { start: vi.fn() } }));

vi.mock("./bridge", () => ({ pihole: bridge }));
vi.mock("./elements", () => ({ piholeSection: { hidden: false } }));
vi.mock("../../../sourcekit/options/cardFormActions", () => ({ cardFormActions: vi.fn(() => "actions") }));

import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import { piholeCardForm } from "./form";
import { piholeActions } from "./options";

const spec = vi.mocked(cardFormActions<"piholeUrl">).mock.calls[0]![0];
const COLORS = { primary: 11, secondary: 22 };

beforeEach(() => vi.clearAllMocks());

it("belongs to the form and the bridge of Pi-hole", () => {
  expect(piholeActions).toBe("actions");
  expect(spec).toMatchObject({ mode: "pihole", secret: { store: bridge, required: true }, bridge });
  expect(spec.form).toBe(piholeCardForm);
  expect(spec.secret!.status.safeParse({ hasKey: true, encryptionAvailable: true }).success).toBe(true);
});

it("starts the card with the origin of the saved address", async () => {
  await spec.start({ piholeUrl: "192.168.1.53/admin/" }, COLORS)!();
  expect(bridge.start).toHaveBeenCalledWith("http://192.168.1.53");
});

it("starts nothing without a usable address", () => {
  expect(spec.start({ piholeUrl: "no address" }, COLORS)).toBeNull();
  expect(spec.start({ piholeUrl: "" }, COLORS)).toBeNull();
});
