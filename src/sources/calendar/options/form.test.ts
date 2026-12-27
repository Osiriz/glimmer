import { expect, it, vi } from "vitest";

vi.mock("./elements", () => ({ calendarSection: { hidden: false } }));
vi.mock("../form/form", () => ({ calendarForm: vi.fn(() => "built") }));
vi.mock("../../../sourcekit/options/cardForm", () => ({ CardForm: vi.fn() }));

import { DEFAULT_SETTINGS } from "../../../shared/settings";
import type { FormParts } from "../../../sourcekit/form/formParts";
import { CardForm } from "../../../sourcekit/options/cardForm";
import { calendarForm } from "../form/form";
import { calendarCardForm } from "./form";

const { build } = vi.mocked(CardForm).mock.calls[0]![0];

it("builds the shared form on the list in the settings of the app", () => {
  expect(calendarCardForm).toBeInstanceOf(CardForm);
  const parts = { draft: { ...DEFAULT_SETTINGS } } as unknown as FormParts;
  expect(build(parts)).toBe("built");
  const [used, store] = vi.mocked(calendarForm).mock.calls[0]!;
  expect(used).toBe(parts);
  expect(store.list()).toBe(parts.draft.calendarList);
});
