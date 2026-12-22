/** What the app and the server need to know about the Clock source: its page, settings and when it is set up. */

import type { SourceDescriptor } from "../../sourcekit/sourceDescriptor";
import { CLOCK_UPDATE_MS } from "./intervals";
import { ClockCardSchema } from "./model";

export const clockSource = {
  templateDir: "clock",
  cardSchema: ClockCardSchema,
  settingKeys: ["clockHuePrimary", "clockHueSecondary", "clockMinimal", "clockUseAppColors"],
  refresh: { everyMs: CLOCK_UPDATE_MS, live: false },
  followsAppColors: true,
  secret: null,
  ready: () => true,
} as const satisfies SourceDescriptor;
