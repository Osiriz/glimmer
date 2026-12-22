/** What the app and the server need to know about the Pi-hole source: its page, settings, secret and when it is set up. */

import type { SourceDescriptor } from "../../sourcekit/sourceDescriptor";
import { PIHOLE_POLL_INTERVAL_MS } from "./intervals";
import { PIHOLE_PASSWORD_PATTERN, PiholeCardSchema, normalizePiholeUrl } from "./model";

export const piholeSource = {
  templateDir: "pihole",
  cardSchema: PiholeCardSchema,
  settingKeys: ["piholeUrl"],
  refresh: { everyMs: PIHOLE_POLL_INTERVAL_MS, live: false },
  followsAppColors: false,
  secret: {
    file: "pihole-password.bin",
    pattern: PIHOLE_PASSWORD_PATTERN,
    label: "secret.password",
    variable: "PIHOLE_PASSWORD",
    optional: false,
    address: { file: "pihole-origin.txt", origin: (settings) => normalizePiholeUrl(settings.piholeUrl) },
  },
  ready: (settings, hasSecret) => hasSecret && normalizePiholeUrl(settings.piholeUrl) !== null,
} as const satisfies SourceDescriptor;
