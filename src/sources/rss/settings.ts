/**
 * The saved settings of the RSS source. Every field has a default, so settings saved by a version without it
 * stay complete. A field name is the key in the saved file and never changes.
 */

import * as z from "zod";
import { CardThemeSchema, HueSchema } from "../../shared/appearance/cardStyle";
import { RSS_DEFAULT_PAGE_SECONDS, RSS_DEFAULT_STYLE, RssFeedsSchema, RssPageSecondsSchema } from "./model";

export const rssSettings = {
  // The feed addresses (each was checked when it was added).
  rssFeeds: RssFeedsSchema.default([]),
  rssHue: HueSchema.default(RSS_DEFAULT_STYLE.hue),
  rssHue2: HueSchema.default(RSS_DEFAULT_STYLE.hue2),
  rssTheme: CardThemeSchema.default(RSS_DEFAULT_STYLE.theme),
  // Seconds a page of entries stays on the screen.
  rssPageSeconds: RssPageSecondsSchema.default(RSS_DEFAULT_PAGE_SECONDS),
  // Whether the card takes the colours of the app. The sliders keep its own colours while the box is ticked.
  rssUseAppColors: z.boolean().default(true),
};

/** The settings of the colours. */
export const RSS_COLORS = {
  follow: "rssUseAppColors",
  primary: "rssHue",
  secondary: "rssHue2",
} as const;

export type RssSettings = z.infer<z.ZodObject<typeof rssSettings>>;
