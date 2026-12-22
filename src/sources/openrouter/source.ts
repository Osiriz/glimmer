/** What the app and the server need to know about the OpenRouter source: its page, settings, secret and when it is set up. */

import type { SourceDescriptor } from "../../sourcekit/sourceDescriptor";
import { OPENROUTER_POLL_INTERVAL_MS } from "./intervals";
import { OPENROUTER_KEY_PATTERN, OpenrouterCardSchema } from "./model";

export const openrouterSource = {
  templateDir: "openrouter",
  cardSchema: OpenrouterCardSchema,
  settingKeys: ["openrouterBudget"],
  refresh: { everyMs: OPENROUTER_POLL_INTERVAL_MS, live: false },
  followsAppColors: false,
  secret: {
    file: "openrouter-key.bin",
    pattern: OPENROUTER_KEY_PATTERN,
    label: "secret.key",
    variable: "OPENROUTER_API_KEY",
    optional: false,
    address: null,
  },
  ready: (_settings, hasSecret) => hasSecret,
} as const satisfies SourceDescriptor;
