import { beforeEach, expect, it, vi } from "vitest";

const { bridge } = vi.hoisted(() => ({ bridge: { start: vi.fn() } }));

vi.mock("./bridge", () => ({ unraid: bridge }));
vi.mock("./elements", () => ({ unraidSection: { hidden: false } }));
vi.mock("../../../sourcekit/options/cardFormActions", () => ({ cardFormActions: vi.fn(() => "actions") }));

import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import { unraidCardForm } from "./form";
import { unraidActions } from "./options";

const spec = vi.mocked(cardFormActions<"unraidUrl">).mock.calls[0]![0];

beforeEach(() => vi.clearAllMocks());

it("belongs to the form and the bridge of Unraid", () => {
  expect(unraidActions).toBe("actions");
  expect(spec).toMatchObject({ mode: "unraid", secret: "required", bridge });
  expect(spec.form).toBe(unraidCardForm);
  expect(spec.status.safeParse({ hasKey: true, encryptionAvailable: true }).success).toBe(true);
});

it("starts the card with the saved setting", async () => {
  await spec.start({ unraidUrl: "tower.local/Dashboard" })!();
  expect(bridge.start).toHaveBeenCalledWith("http://tower.local");
});

it("starts nothing without a usable setting", () => {
  expect(spec.start({})).toBeNull();
  expect(spec.start({ unraidUrl: "ftp://x" })).toBeNull();
});
