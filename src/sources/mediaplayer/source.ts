/** What the app and the server need to know about the Media Player source: its page, settings and when it is set up. */

import type { SourceDescriptor } from "../../sourcekit/sourceDescriptor";
import { MEDIAPLAYER_TICK_MS } from "./intervals";
import { MediaplayerCardSchema } from "./model";

export const mediaplayerSource = {
  templateDir: "mediaplayer",
  cardSchema: MediaplayerCardSchema,
  settingKeys: [],
  refresh: { everyMs: MEDIAPLAYER_TICK_MS, live: true },
  followsAppColors: false,
  secret: null,
  // Nothing to set up: the media sessions of this PC are always there.
  ready: () => true,
} as const satisfies SourceDescriptor;
