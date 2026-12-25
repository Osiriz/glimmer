/** What the app and the server need to know about the LibreHardwareMonitor source: its page, settings, secret and when it is set up. */

import { BASIC_LOGIN_PATTERN } from "../../sourcekit/basicLogin";
import type { SourceDescriptor } from "../../sourcekit/sourceDescriptor";
import { LHM_POLL_INTERVAL_MS } from "./intervals";
import { LhmCardSchema, normalizeLhmEndpoint } from "./model";

export const lhmSource = {
  templateDir: "lhm",
  cardSchema: LhmCardSchema,
  settingKeys: [
    "lhmHost",
    "lhmPort",
    "lhmHue",
    "lhmHue2",
    "lhmTheme",
    "lhmLayout",
    "lhmHistory",
    "lhmUseAppColors",
  ],
  refresh: { everyMs: LHM_POLL_INTERVAL_MS, live: false },
  followsAppColors: true,
  secret: {
    file: "lhm-login.bin",
    pattern: BASIC_LOGIN_PATTERN,
    label: "secret.login",
    variable: "LHM_LOGIN",
    optional: true,
    address: {
      file: "lhm-origin.txt",
      origin: (settings) => normalizeLhmEndpoint(settings.lhmHost, settings.lhmPort),
    },
  },
  // The app also asks for one successful load first (`lhmConfigured`); on the server the default address is its host.
  ready: (settings) => normalizeLhmEndpoint(settings.lhmHost, settings.lhmPort) !== null,
} as const satisfies SourceDescriptor;
