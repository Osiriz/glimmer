/** The IPC channels of the RSS source: the arguments the main process accepts. */

import * as z from "zod";
import { CardThemeSchema, HueSchema } from "../../shared/appearance/cardStyle";
import { cardChannels } from "../../sourcekit/ipcSchemas";
import { RSS_MAX_FEEDS, RSS_URL_MAX_LENGTH, RssPageSecondsSchema } from "./model";

export const rssIpc = {
  ...cardChannels("rss"),
  // The address of a feed to check (shape only; main normalizes it and asks the server).
  "rss:check": z.tuple([z.string().max(RSS_URL_MAX_LENGTH)]),
  // The feed addresses (shape only; main normalizes each again), the two accent positions, theme and seconds per page.
  "rss:start": z.tuple([
    z.array(z.string().max(RSS_URL_MAX_LENGTH)).min(1).max(RSS_MAX_FEEDS),
    HueSchema,
    HueSchema,
    CardThemeSchema,
    RssPageSecondsSchema,
  ]),
  // Recolour the running card (the two accent positions and theme); needs no new request.
  "rss:setStyle": z.tuple([HueSchema, HueSchema, CardThemeSchema]),
  // Change how long a page stays on the running screen; needs no new request.
  "rss:setPageSeconds": z.tuple([RssPageSecondsSchema]),
} as const;
