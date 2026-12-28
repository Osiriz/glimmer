/**
 * What the app does with the RSS form: the feeds and the look are sent to the main process, which polls. Addresses may
 * carry private tokens, so they are never logged.
 */

import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import { RSS_COLORS } from "../settings";
import { rssStart, rssStyle } from "../start";
import { rss } from "./bridge";
import { rssCardForm } from "./form";

export const rssActions = cardFormActions({
  mode: "rss",
  label: "RSS",
  form: rssCardForm,
  bridge: rss,
  look: {
    colors: RSS_COLORS,
    restyle: (colors, saved) => rss.setStyle(...rssStyle(saved, colors)),
  },
  apply: ({ rssPageSeconds }) => {
    if (rssPageSeconds !== undefined) rss.setPageSeconds(rssPageSeconds);
  },
  content: { keys: ["rssFeeds"], empty: "rss.noFeeds" },
  start: (saved, colors) =>
    saved.rssFeeds.length === 0 ? null : () => rss.start(...rssStart(saved, colors)),
});
