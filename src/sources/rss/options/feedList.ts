/**
 * The list of feeds in the RSS form: one row per address with a button that removes it. Thin DOM
 * code (element creation and event delegation); what a row says comes from `feedLabel` and what
 * happens on removal is decided in options.ts. Kept free of the settings module, so the settings can
 * draw the saved list without an import cycle.
 */

import { t } from "../../../shared/i18n/translate";
import { rssFeedList, rssLoadBtn } from "./elements";
import { feedLabel } from "../model";

/**
 * One row of the list.
 * @param url the feed address
 * @returns the row element
 */
function feedRow(url: string): HTMLLIElement {
  const label = feedLabel(url);
  const row = document.createElement("li");
  row.className = "feed-item";
  const name = document.createElement("span");
  name.className = "feed-name";
  name.textContent = label;
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "badge-remove";
  remove.dataset["url"] = url;
  remove.setAttribute("aria-label", t("rss.remove", { name: label }));
  remove.textContent = "×";
  row.append(name, remove);
  return row;
}

/**
 * Draw the list. Load needs at least one feed.
 * @param feeds the feed addresses, in the order they were added
 */
export function showRssFeeds(feeds: readonly string[]): void {
  rssFeedList.replaceChildren(...feeds.map(feedRow));
  rssLoadBtn.disabled = feeds.length === 0;
}

/**
 * The feed a click on the list asks to remove.
 * @param event the click event on the list
 * @returns the address of the row whose remove button was clicked, null for any other click
 */
export function removedFeed(event: Event): string | null {
  if (!(event.target instanceof Element)) return null;
  return event.target.closest<HTMLButtonElement>("button[data-url]")?.dataset["url"] ?? null;
}
