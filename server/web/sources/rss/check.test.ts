import { describe, expect, it } from "vitest";
import { isMessageKey } from "../../../../src/shared/i18n/messages";
import { DEFAULT_SETTINGS } from "../../../../src/shared/settings";
import { RSS_MAX_FEEDS, RSS_REJECT_REASONS } from "../../../../src/sources/rss/model";
import { checkFeedAddress, checkRss, rssRejectText } from "./check";

it("sends its own settings and nothing else", () => {
  const { rssPageSeconds, rssTheme, rssUseAppColors, rssHue, rssHue2 } = DEFAULT_SETTINGS;
  const rssFeeds = ["https://example.com/feed"];
  expect(checkRss({ ...DEFAULT_SETTINGS, rssFeeds })).toEqual({
    ok: true,
    patch: { rssFeeds, rssPageSeconds, rssTheme, rssUseAppColors, rssHue, rssHue2 },
    secrets: [],
  });
});

it("has a text for every reason a feed is refused", () => {
  for (const reason of RSS_REJECT_REASONS) expect(isMessageKey(rssRejectText(reason))).toBe(true);
});

describe("checkFeedAddress", () => {
  it("accepts a new address in its canonical form", () => {
    expect(checkFeedAddress([], " https://example.com/feed#top ")).toEqual({
      ok: true,
      url: "https://example.com/feed",
    });
  });

  it("refuses what is not an address, a duplicate and a full list", () => {
    expect(checkFeedAddress([], "nope")).toEqual({ ok: false, say: { key: "rss.invalidUrl" } });
    expect(checkFeedAddress(["https://example.com/feed"], "https://example.com/feed")).toEqual({
      ok: false,
      say: { key: "rss.alreadyListed" },
    });
    const full = Array.from({ length: RSS_MAX_FEEDS }, (_, index) => `https://example.com/${index}`);
    expect(checkFeedAddress(full, "https://example.org/")).toEqual({
      ok: false,
      say: { key: "rss.listFull", params: { max: RSS_MAX_FEEDS } },
    });
  });
});
