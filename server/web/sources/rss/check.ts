/** What the form of RSS may send, which feeds it takes, and the texts for the ones it refuses. */

import type { MessageKey } from "../../../../src/shared/i18n/messages";
import type { AppSettings } from "../../../../src/shared/settings";
import { normalizeFeedUrl, RSS_MAX_FEEDS, type RssRejectReason } from "../../../../src/sources/rss/model";
import { formCheck, type FormCheck, pick } from "../../../../src/sourcekit/form/check";
import type { Say } from "../../view";

/**
 * Check the form: every feed was checked when it was added.
 * @param draft the settings of the controls
 * @returns the settings to send
 */
export function checkRss(draft: AppSettings): FormCheck {
  return formCheck(
    {},
    pick(draft, ["rssFeeds", "rssPageSeconds", "rssTheme", "rssUseAppColors", "rssHue", "rssHue2"]),
  );
}

/** The text of every reason a feed was refused. */
const RSS_TEXTS: Readonly<Record<RssRejectReason, MessageKey>> = {
  "invalid-url": "rss.invalidUrl",
  unreachable: "rss.unreachable",
  "http-error": "rss.httpError",
  "too-large": "rss.tooLarge",
  "not-feed": "rss.notFeed",
};

/**
 * The text for a refused feed.
 * @param reason the reason the server gave
 * @returns the catalogue key
 */
export function rssRejectText(reason: RssRejectReason): MessageKey {
  return RSS_TEXTS[reason];
}

/** The feed list after an address was typed (before the server checked the feed). */
export type FeedAdd = { readonly ok: true; readonly url: string } | { readonly ok: false; readonly say: Say };

/**
 * Check an address before it goes to the server: a usable address that is not in the list yet, with room left.
 * @param feeds the list
 * @param text what the user typed
 * @returns the normalised address, or the text to show
 */
export function checkFeedAddress(feeds: readonly string[], text: string): FeedAdd {
  const url = normalizeFeedUrl(text);
  if (url === null) return { ok: false, say: { key: "rss.invalidUrl" } };
  if (feeds.includes(url)) return { ok: false, say: { key: "rss.alreadyListed" } };
  if (feeds.length >= RSS_MAX_FEEDS)
    return { ok: false, say: { key: "rss.listFull", params: { max: RSS_MAX_FEEDS } } };
  return { ok: true, url };
}
