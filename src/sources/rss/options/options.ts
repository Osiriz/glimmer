/**
 * RSS content mode (renderer side): the feed list form, the colour controls, starting and
 * stopping the template view, and capturing its frames for the display.
 *
 * There are no credentials. An address is only added to the list after the main process checked
 * it (the server answers and the answer is a readable feed); the list and the colours are
 * settings (localStorage) and are passed to the main process on every start, which validates
 * the addresses again. The card itself is rendered by the template view in the main process;
 * this module captures its frames whenever the template reports that it painted a new card (no
 * polling). Addresses may carry private tokens, so they are never logged.
 */

import type { MessageKey } from "../../../shared/i18n/messages";
import { t, tn } from "../../../shared/i18n/translate";
import { onAppStyleChange, readAppStyle } from "../../../renderer/appThemeForm";
import { logger } from "../../../renderer/elements";
import { rss } from "./bridge";
import {
  rssAddBtn,
  rssAppColorsCheckbox,
  rssFeedInput,
  rssFeedList,
  rssForm,
  rssHue2Range,
  rssHueRange,
  rssLoadBtn,
  rssPageSecondsSelect,
  rssStatus,
  rssThemeSelect,
} from "./elements";
import { ipcErrorMessage } from "../../../renderer/ipcErrors";
import { removedFeed, showRssFeeds } from "./feedList";
import { readRssFollowsApp, readRssPageSeconds, readRssStyle, syncRssColors, updateRssSwatch } from "./form";
import { saveSettings } from "../../../renderer/settings";
import { state } from "../../../renderer/state";
import {
  removeStoredSecret,
  startTemplateCard,
  wireCardSignals,
} from "../../../sourcekit/options/templateCard";
import { normalizeFeedUrl, RSS_MAX_FEEDS, RssCheckSchema } from "../model";
import type { RssRejectReason } from "../model";
import { rssState } from "./state";

/** The text the user is told (catalogue key) when the check refused an address. */
const REJECT_KEYS: Readonly<Record<RssRejectReason, MessageKey>> = {
  "invalid-url": "rss.invalidUrl",
  unreachable: "rss.unreachable",
  "http-error": "rss.httpError",
  "too-large": "rss.tooLarge",
  "not-feed": "rss.notFeed",
};

/**
 * Show a line below the form.
 * @param text the status text ("" clears it)
 */
function setStatus(text: string): void {
  rssStatus.textContent = text;
}

/**
 * Whether the card is on the display right now (a changed list must then be applied at once).
 * @returns true while the RSS mode is active and its card is loaded
 */
function cardIsRunning(): boolean {
  return state.screenMode === "rss" && state.websiteLoaded;
}

/**
 * Open the template view and start polling the feeds. The first card arrives later; its
 * "painted" signal triggers the capture.
 */
export async function loadRss(): Promise<void> {
  await startTemplateCard({
    mode: "rss",
    label: "RSS",
    bridge: rss,
    loadButton: rssLoadBtn,
    setStatus,
    start: () => {
      const style = readRssStyle();
      return rss.start(rssState.feeds, style.hue, style.hue2, style.theme, readRssPageSeconds());
    },
    keepLoadButtonDisabled: () => rssState.feeds.length === 0,
  });
}

/**
 * Start the card from the saved feeds, if there are any
 * (used when the mode is selected and after the display connected).
 */
export async function autoLoadRss(): Promise<void> {
  if (rssState.feeds.length > 0) await loadRss();
}

/** Apply a changed list: a card that is on the display restarts with it, the last feed removed ends it. */
async function applyFeedChange(): Promise<void> {
  showRssFeeds(rssState.feeds);
  saveSettings();
  if (!cardIsRunning()) return;
  if (rssState.feeds.length === 0) {
    await removeStoredSecret({
      clear: () => Promise.resolve(rss.stop()),
      setStatus,
      message: t("rss.noFeedsLeft"),
      refresh: () => Promise.resolve(),
    });
  } else {
    await loadRss();
  }
}

/** Check the typed address and add it to the list when it is a usable feed. */
async function addFeed(): Promise<void> {
  // Enter can arrive while a check is running.
  if (rssAddBtn.disabled) return;
  rssFeedInput.setCustomValidity("");
  const url = normalizeFeedUrl(rssFeedInput.value);
  if (url === null) {
    setStatus(t(REJECT_KEYS["invalid-url"]));
    rssFeedInput.focus();
    return;
  }
  if (rssState.feeds.includes(url)) {
    setStatus(t("rss.alreadyListed"));
    return;
  }
  if (rssState.feeds.length >= RSS_MAX_FEEDS) {
    setStatus(t("rss.listFull", { max: RSS_MAX_FEEDS }));
    return;
  }
  rssAddBtn.disabled = true;
  setStatus(t("rss.checking"));
  try {
    const check = RssCheckSchema.parse(await rss.check(url));
    if (!check.ok) {
      setStatus(t(REJECT_KEYS[check.reason]));
      return;
    }
    rssState.feeds = [...rssState.feeds, url];
    rssFeedInput.value = "";
    setStatus(check.entries === 0 ? t("rss.addedEmpty") : tn("rss.added", check.entries));
    await applyFeedChange();
  } catch (error) {
    setStatus(ipcErrorMessage(error));
    logger.warn(`RSS feed check failed: ${ipcErrorMessage(error)}`);
  } finally {
    rssAddBtn.disabled = false;
  }
}

/**
 * Take a feed off the list.
 * @param url the address of the feed to remove
 */
async function removeFeed(url: string): Promise<void> {
  rssState.feeds = rssState.feeds.filter((feed) => feed !== url);
  setStatus("");
  await applyFeedChange();
}

/** Send the picked colours to the card (no new request). */
function sendStyle(): void {
  const style = readRssStyle();
  rss.setStyle(style.hue, style.hue2, style.theme);
}

/** Send the picked colours to the card (no new request) and save them. */
function applyStyle(): void {
  sendStyle();
  saveSettings();
}

/** Send the picked time per page to the card (no new request) and save it. */
function applyPageSeconds(): void {
  rss.setPageSeconds(readRssPageSeconds());
  saveSettings();
}

/** Wire the form, the colour controls and the "card painted" signal of the template view. */
export function wireRssControls(): void {
  rssForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (rssState.feeds.length > 0) void loadRss();
  });
  rssAddBtn.addEventListener("click", () => void addFeed());
  // Enter adds the typed address (it must not load the card).
  rssFeedInput.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    void addFeed();
  });
  rssFeedList.addEventListener("click", (event) => {
    const url = removedFeed(event);
    if (url !== null) void removeFeed(url);
  });
  // Dragging only previews the colour; the card is recoloured on release (every repaint
  // of the whole screen costs about two seconds on the serial link).
  rssHueRange.addEventListener("input", updateRssSwatch);
  rssHueRange.addEventListener("change", applyStyle);
  rssHue2Range.addEventListener("input", updateRssSwatch);
  rssHue2Range.addEventListener("change", applyStyle);
  rssThemeSelect.addEventListener("change", () => {
    updateRssSwatch();
    applyStyle();
  });
  // The box shows the colours of the app (locked) or brings the picked ones back; the card follows.
  rssAppColorsCheckbox.addEventListener("change", () => {
    syncRssColors(readAppStyle());
    applyStyle();
  });
  // The colours of the app changed (a slider, Windows, the default colours): follow them while the box is ticked.
  // A step of the colour cycle only recolours the card, nothing is saved at its pace (D73).
  onAppStyleChange((appStyle, cycleStep) => {
    if (!readRssFollowsApp()) return;
    syncRssColors(appStyle);
    if (cycleStep) sendStyle();
    else applyStyle();
  });
  rssPageSecondsSelect.addEventListener("change", applyPageSeconds);
  wireCardSignals("rss", rss);
}
