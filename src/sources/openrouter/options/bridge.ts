/** What the OpenRouter form asks of the main process. */

import { cardBridge, invokeSource, secretBridge } from "../../../sourcekit/options/cardBridge";

export const openrouter = {
  ...cardBridge("openrouter"),
  ...secretBridge("openrouter"),
  // Open the template and start polling; the budget is the monthly one in US dollars (null: none).
  start: (budget: number | null) => invokeSource("openrouter:start", budget),
};
