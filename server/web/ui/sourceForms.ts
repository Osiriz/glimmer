/** The form of every source the server offers: one line per source, a missing one does not compile. */

import type { FormMode } from "../formModes";
import { clockForm } from "../sources/clock/form";
import { discordForm } from "../sources/discord/form";
import { galleryForm } from "../sources/gallery/form";
import { lhmForm } from "../sources/lhm/form";
import { openrouterForm } from "../sources/openrouter/form";
import { adguardhomeForm } from "../sources/adguardhome/form";
import { piholeForm } from "../../../src/sources/pihole/form/form";
import { calendarForm } from "../sources/calendar/form";
import { rssForm } from "../sources/rss/form";
import { steamForm } from "../sources/steam/form";
import { unraidForm } from "../sources/unraid/form";
import { uptimekumaForm } from "../sources/uptimekuma/form";
import { customapiForm } from "../sources/customapi/form";
import { weatherForm } from "../sources/weather/form";
import { websiteForm } from "../sources/website/form";
import type { BuildSourceForm } from "./formKit";

export const SOURCE_FORMS: Readonly<Record<FormMode, BuildSourceForm>> = {
  clock: clockForm,
  website: websiteForm,
  gallery: galleryForm,
  steam: steamForm,
  openrouter: openrouterForm,
  unraid: unraidForm,
  weather: weatherForm,
  lhm: lhmForm,
  rss: rssForm,
  calendar: calendarForm,
  discord: discordForm,
  pihole: (kit) => piholeForm(kit, kit.draft),
  adguardhome: adguardhomeForm,
  uptimekuma: uptimekumaForm,
  customapi: customapiForm,
};
