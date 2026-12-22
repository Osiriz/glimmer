/** What the app and the server need to know about the Steam source: its page, settings, secret and when it is set up. */

import type { SourceDescriptor } from "../../sourcekit/sourceDescriptor";
import { STEAM_FAST_INTERVAL_MS, STEAM_SLOW_INTERVAL_MS } from "./intervals";
import { STEAM_ID_PATTERN, STEAM_KEY_PATTERN, SteamCardSchema } from "./model";

export const steamSource = {
  templateDir: "steam",
  cardSchema: SteamCardSchema,
  settingKeys: ["steamId"],
  refresh: { everyMs: [STEAM_FAST_INTERVAL_MS, STEAM_SLOW_INTERVAL_MS], live: false },
  followsAppColors: false,
  secret: {
    file: "steam-key.bin",
    pattern: STEAM_KEY_PATTERN,
    label: "secret.apiKey",
    variable: "STEAM_API_KEY",
    optional: false,
    address: null,
  },
  ready: (settings, hasSecret) => hasSecret && STEAM_ID_PATTERN.test(settings.steamId.trim()),
} as const satisfies SourceDescriptor;
