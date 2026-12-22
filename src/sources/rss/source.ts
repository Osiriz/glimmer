/** What the app and the server need to know about the RSS source: its page, settings and when it is set up. */

import type { SourceDescriptor } from "../../sourcekit/sourceDescriptor";
import { RSS_POLL_INTERVAL_MS } from "./intervals";
import { RssCardSchema } from "./model";

export const rssSource = {
  templateDir: "rss",
  cardSchema: RssCardSchema,
  settingKeys: ["rssFeeds", "rssHue", "rssHue2", "rssTheme", "rssPageSeconds", "rssUseAppColors"],
  refresh: { everyMs: RSS_POLL_INTERVAL_MS, live: false },
  followsAppColors: true,
  secret: null,
  ready: (settings) => settings.rssFeeds.length > 0,
} as const satisfies SourceDescriptor;
