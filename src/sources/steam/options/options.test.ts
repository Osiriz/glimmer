import { beforeEach, expect, it, vi } from "vitest";

const { bridge } = vi.hoisted(() => ({ bridge: { start: vi.fn() } }));

vi.mock("./bridge", () => ({ steam: bridge }));
vi.mock("./elements", () => ({ steamSection: { hidden: false } }));
vi.mock("../../../sourcekit/options/cardFormActions", () => ({ cardFormActions: vi.fn(() => "actions") }));

import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import { steamCardForm } from "./form";
import { steamActions } from "./options";

const spec = vi.mocked(cardFormActions<"steamId">).mock.calls[0]![0];

beforeEach(() => vi.clearAllMocks());

it("belongs to the form and the bridge of Steam", () => {
  expect(steamActions).toBe("actions");
  expect(spec).toMatchObject({ mode: "steam", secret: "required", bridge });
  expect(spec.form).toBe(steamCardForm);
  expect(spec.status.safeParse({ hasKey: true, encryptionAvailable: true }).success).toBe(true);
});

it("starts the card with the saved setting", async () => {
  await spec.start({ steamId: "76561198000000000" })!();
  expect(bridge.start).toHaveBeenCalledWith("76561198000000000");
});

it("starts nothing without a usable setting", () => {
  expect(spec.start({})).toBeNull();
  expect(spec.start({ steamId: "123" })).toBeNull();
});
