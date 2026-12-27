import { beforeEach, expect, it, vi } from "vitest";

const { bridge } = vi.hoisted(() => ({ bridge: { start: vi.fn() } }));

vi.mock("./bridge", () => ({ openrouter: bridge }));
vi.mock("./elements", () => ({ openrouterSection: { hidden: false } }));
vi.mock("../../../sourcekit/options/cardFormActions", () => ({ cardFormActions: vi.fn(() => "actions") }));

import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import { openrouterCardForm } from "./form";
import { openrouterActions } from "./options";

const spec = vi.mocked(cardFormActions<"openrouterBudget">).mock.calls[0]![0];
const COLORS = { primary: 11, secondary: 22 };

beforeEach(() => vi.clearAllMocks());

it("belongs to the form and the bridge of OpenRouter", () => {
  expect(openrouterActions).toBe("actions");
  expect(spec).toMatchObject({ mode: "openrouter", secret: { store: bridge, required: true }, bridge });
  expect(spec.form).toBe(openrouterCardForm);
  expect(spec.secret!.status.safeParse({ hasKey: true, encryptionAvailable: true }).success).toBe(true);
});

it("starts the card with the saved setting", async () => {
  await spec.start({ openrouterBudget: "24,50" }, COLORS)!();
  expect(bridge.start).toHaveBeenCalledWith(24.5);
});

it("shows no budget when none or no amount is saved", async () => {
  await spec.start({ openrouterBudget: "" }, COLORS)!();
  await spec.start({ openrouterBudget: "abc" }, COLORS)!();
  expect(bridge.start.mock.calls).toEqual([[null], [null]]);
});
