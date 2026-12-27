/**
 * What the app does with the RSS form: the feeds and the look are sent to the main process, which polls. Addresses may
 * carry private tokens, so they are never logged.
 */

import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import { RSS_COLORS } from "../settings";
import { rss } from "./bridge";
import { rssCardForm } from "./form";

export const rssActions = cardFormActions({
  mode: "rss",
  label: "RSS",
  form: rssCardForm,
  bridge: rss,
  look: {
    colors: RSS_COLORS,
    restyle: ({ primary, secondary }, { rssTheme }) => rss.setStyle(primary, secondary, rssTheme),
  },
  apply: ({ rssPageSeconds }) => {
    if (rssPageSeconds !== undefined) rss.setPageSeconds(rssPageSeconds);
  },
  content: { keys: ["rssFeeds"], empty: "rss.noFeeds" },
  start: ({ rssFeeds, rssTheme, rssPageSeconds }, { primary, secondary }) =>
    rssFeeds.length === 0 ? null : () => rss.start(rssFeeds, primary, secondary, rssTheme, rssPageSeconds),
});
