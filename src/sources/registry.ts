/**
 * The card sources (D79): one line per source. What the app and the server both need to know about it is in the
 * `source.ts` of its folder; what it does (its requests, its card) in its `host/`.
 *
 * The lists of both variants are derived from this table: the page folders, the files and channels of the secrets, the
 * variables of the container, what a changed setting starts again, and the modes the switcher and the tray offer.
 * A name added to `names.ts` does not compile until it has its line here.
 */

import { adguardhomeSource } from "./adguardhome/source";
import { beszelSource } from "./beszel/source";
import { calendarSource } from "./calendar/source";
import { clockSource } from "./clock/source";
import { discordSource } from "./discord/source";
import { lhmSource } from "./lhm/source";
import { mediaplayerSource } from "./mediaplayer/source";
import { openrouterSource } from "./openrouter/source";
import { piholeSource } from "./pihole/source";
import { rssSource } from "./rss/source";
import { steamSource } from "./steam/source";
import { unraidSource } from "./unraid/source";
import { uptimekumaSource } from "./uptimekuma/source";
import { customapiSource } from "./customapi/source";
import { weatherSource } from "./weather/source";
import type { SourceDescriptor } from "../sourcekit/sourceDescriptor";
import { TEMPLATE_MODES } from "./names";
import type { TemplateMode } from "./names";

/** The table. */
export const SOURCES = {
  clock: clockSource,
  steam: steamSource,
  openrouter: openrouterSource,
  unraid: unraidSource,
  weather: weatherSource,
  lhm: lhmSource,
  rss: rssSource,
  calendar: calendarSource,
  discord: discordSource,
  pihole: piholeSource,
  adguardhome: adguardhomeSource,
  uptimekuma: uptimekumaSource,
  beszel: beszelSource,
  customapi: customapiSource,
  mediaplayer: mediaplayerSource,
} as const satisfies Readonly<Record<TemplateMode, SourceDescriptor>>;

/** The sources that keep a secret. */
export type SecretMode = {
  [M in TemplateMode]: (typeof SOURCES)[M]["secret"] extends null ? never : M;
}[TemplateMode];

/** The sources that keep a secret, in menu order. */
export const SECRET_MODES: readonly SecretMode[] = TEMPLATE_MODES.filter(
  (mode): mode is SecretMode => SOURCES[mode].secret !== null,
);
