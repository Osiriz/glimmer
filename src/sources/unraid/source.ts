/** What the app and the server need to know about the Unraid source: its page, settings, secret and when it is set up. */

import { normalizeServerUrl } from "../../sourcekit/serverUrl";
import type { SourceDescriptor } from "../../sourcekit/sourceDescriptor";
import { UNRAID_POLL_INTERVAL_MS } from "./intervals";
import { UNRAID_KEY_PATTERN, UnraidCardSchema } from "./model";

export const unraidSource = {
  templateDir: "unraid",
  cardSchema: UnraidCardSchema,
  settingKeys: ["unraidUrl"],
  refresh: { everyMs: UNRAID_POLL_INTERVAL_MS, live: false },
  followsAppColors: false,
  secret: {
    file: "unraid-key.bin",
    pattern: UNRAID_KEY_PATTERN,
    label: "secret.apiKey",
    variable: "UNRAID_API_KEY",
    optional: false,
    address: { file: "unraid-origin.txt", origin: (settings) => normalizeServerUrl(settings.unraidUrl) },
  },
  ready: (settings, hasSecret) => hasSecret && normalizeServerUrl(settings.unraidUrl) !== null,
} as const satisfies SourceDescriptor;
