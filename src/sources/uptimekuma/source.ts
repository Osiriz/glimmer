/** What the app and the server need to know about the Uptime Kuma source: its page, settings and when it is set up. */

import type { SourceDescriptor } from "../../sourcekit/sourceDescriptor";
import { UPTIMEKUMA_POLL_INTERVAL_MS } from "./intervals";
import { UptimekumaCardSchema, parseStatusPageUrl } from "./model";

export const uptimekumaSource = {
  templateDir: "uptimekuma",
  cardSchema: UptimekumaCardSchema,
  settingKeys: [
    "uptimekumaUrl",
    "uptimekumaHue",
    "uptimekumaHue2",
    "uptimekumaTheme",
    "uptimekumaUseAppColors",
  ],
  refresh: { everyMs: UPTIMEKUMA_POLL_INTERVAL_MS, live: false },
  followsAppColors: true,
  secret: null,
  ready: (settings) => parseStatusPageUrl(settings.uptimekumaUrl) !== null,
} as const satisfies SourceDescriptor;
