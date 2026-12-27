import { describe, expect, it } from "vitest";
import { checkOpenrouter } from "./check";

const KEY = `sk-or-v1-${"a".repeat(64)}`;

describe("the form of Openrouter", () => {
  it("sends the setting and stores what was typed as the key", () => {
    expect(checkOpenrouter({ budget: " 24,50 ", key: KEY }, false)).toEqual({
      ok: true,
      patch: { openrouterBudget: "24,50" },
      secrets: [{ channel: "openrouter:saveSecret", args: [KEY] }],
    });
  });

  it("ignores spaces around a pasted key", () => {
    expect(checkOpenrouter({ budget: "", key: ` ${KEY}\n` }, false)).toMatchObject({
      secrets: [{ channel: "openrouter:saveSecret", args: [KEY] }],
    });
    expect(checkOpenrouter({ budget: "", key: "  " }, true)).toMatchObject({ ok: true, secrets: [] });
  });

  it("keeps a stored key when the field stays empty", () => {
    expect(checkOpenrouter({ budget: " 24,50 ", key: "" }, true)).toMatchObject({ ok: true, secrets: [] });
  });

  it.each(["abc"])("refuses %j", (budget) => {
    expect(checkOpenrouter({ budget, key: KEY }, false)).toEqual({
      ok: false,
      errors: { openrouterBudget: "openrouter.budgetInvalid" },
    });
  });

  it.each(["", "  "])("needs no budget: %j", (budget) => {
    expect(checkOpenrouter({ budget, key: KEY }, false)).toMatchObject({
      ok: true,
      patch: { openrouterBudget: "" },
    });
  });

  it("names every wrong field", () => {
    expect(checkOpenrouter({ budget: "abc", key: "" }, false)).toEqual({
      ok: false,
      errors: { openrouterBudget: "openrouter.budgetInvalid", secret: "openrouter.keyMissing" },
    });
    expect(checkOpenrouter({ budget: " 24,50 ", key: "nope" }, false)).toEqual({
      ok: false,
      errors: { secret: "openrouter.keyInvalid" },
    });
  });
});
