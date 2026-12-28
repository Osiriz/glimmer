/** The form of every source the server offers: one line per source, a missing one does not compile. */

import type { FormMode } from "../formModes";
import { clockForm } from "../../../src/sources/clock/form/form";
import { discordForm } from "../../../src/sources/discord/form/form";
import { galleryForm } from "../sources/gallery/form";
import { lhmForm } from "../sources/lhm/form";
import { openrouterForm } from "../../../src/sources/openrouter/form/form";
import { adguardhomeForm } from "../../../src/sources/adguardhome/form/form";
import { piholeForm } from "../../../src/sources/pihole/form/form";
import { calendarForm } from "../sources/calendar/form";
import { rssForm } from "../../../src/sources/rss/form/form";
import { steamForm } from "../../../src/sources/steam/form/form";
import { unraidForm } from "../../../src/sources/unraid/form/form";
import { uptimekumaForm } from "../../../src/sources/uptimekuma/form/form";
import { beszelForm } from "../../../src/sources/beszel/form/form";
import { customapiForm } from "../sources/customapi/form";
import { weatherForm } from "../../../src/sources/weather/form/form";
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
  pihole: piholeForm,
  adguardhome: adguardhomeForm,
  uptimekuma: uptimekumaForm,
  beszel: beszelForm,
  customapi: customapiForm,
};
