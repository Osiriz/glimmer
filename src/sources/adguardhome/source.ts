/** What the app and the server need to know about the AdGuard Home source: its page, settings, secret and when it is set up. */

import { BASIC_LOGIN_PATTERN } from "../../sourcekit/basicLogin";
import type { SourceDescriptor } from "../../sourcekit/sourceDescriptor";
import { ADGUARDHOME_POLL_INTERVAL_MS } from "./intervals";
import { AdguardhomeCardSchema, normalizeAdguardhomeUrl } from "./model";

export const adguardhomeSource = {
  templateDir: "adguardhome",
  cardSchema: AdguardhomeCardSchema,
  settingKeys: ["adguardhomeUrl"],
  refresh: { everyMs: ADGUARDHOME_POLL_INTERVAL_MS, live: false },
  followsAppColors: false,
  secret: {
    file: "adguardhome-login.bin",
    pattern: BASIC_LOGIN_PATTERN,
    label: "secret.login",
    variable: "ADGUARDHOME_LOGIN",
    // AdGuard Home also runs without a user.
    optional: true,
    address: {
      file: "adguardhome-origin.txt",
      origin: (settings) => normalizeAdguardhomeUrl(settings.adguardhomeUrl),
    },
  },
  ready: (settings) => normalizeAdguardhomeUrl(settings.adguardhomeUrl) !== null,
} as const satisfies SourceDescriptor;
