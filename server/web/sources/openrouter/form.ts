/** The form of OpenRouter. Thin DOM code: the rules are in `check.ts`. */

import type { FormKit, SourceForm } from "../../ui/formKit";
import { checkOpenrouter } from "./check";

/**
 * Build the form.
 * @param kit what it is built with
 * @returns the fields and their check
 */
export function openrouterForm(kit: FormKit): SourceForm {
  const key = kit.secret("common.managementKey", {
    removeLabel: "common.removeStoredKey",
    info: {
      label: "openrouter.keyInfoLabel",
      texts: ["openrouter.keyInfo1"],
      links: [{ url: "https://openrouter.ai/settings/management-keys", text: "openrouter.keyCreate" }],
    },
  });
  const budget = kit.text("openrouterBudget", "openrouter.budgetLabel", {
    value: kit.draft.openrouterBudget,
    maxLength: 12,
    info: { label: "openrouter.budgetInfoLabel", texts: ["openrouter.budgetInfo"] },
  });
  return {
    nodes: [key.root, budget.root],
    check: () => checkOpenrouter({ budget: budget.input.value, key: key.input.value }, kit.hasSecret),
  };
}
