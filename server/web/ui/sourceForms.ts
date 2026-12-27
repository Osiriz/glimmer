/** The form of every source the server offers: one line per source, a missing one does not compile. */

import type { FormMode } from "../formModes";
import { clockForm } from "../sources/clock/form";
import { discordForm } from "../sources/discord/form";
import { galleryForm } from "../sources/gallery/form";
import { lhmForm } from "../sources/lhm/form";
import { openrouterForm } from "../../../src/sources/openrouter/form/form";
import { adguardhomeForm } from "../../../src/sources/adguardhome/form/form";
import { piholeForm } from "../../../src/sources/pihole/form/form";
import { calendarForm } from "../sources/calendar/form";
import { rssForm } from "../sources/rss/form";
import { steamForm } from "../../../src/sources/steam/form/form";
import { unraidForm } from "../../../src/sources/unraid/form/form";
import { uptimekumaForm } from "../sources/uptimekuma/form";
import { customapiForm } from "../sources/customapi/form";
import { weatherForm } from "../sources/weather/form";
import { websiteForm } from "../sources/website/form";
import type { FormParts, SourceForm } from "../../../src/sourcekit/form/formParts";
import type { AppSettings } from "../../../src/shared/settings";
import type { BuildSourceForm } from "./formKit";

/**
 * A form that the app window has too (`src/sources/<name>/form/`).
 * @param build builds it from the shared parts and the saved settings
 * @returns the form for this page
 */
const shared =
  (build: (parts: FormParts, saved: AppSettings) => SourceForm): BuildSourceForm =>
  (kit) =>
    build(kit, kit.draft);

export const SOURCE_FORMS: Readonly<Record<FormMode, BuildSourceForm>> = {
  clock: clockForm,
  website: websiteForm,
  gallery: galleryForm,
  steam: shared(steamForm),
  openrouter: shared(openrouterForm),
  unraid: shared(unraidForm),
  weather: weatherForm,
  lhm: lhmForm,
  rss: rssForm,
  calendar: calendarForm,
  discord: discordForm,
  pihole: shared(piholeForm),
  adguardhome: shared(adguardhomeForm),
  uptimekuma: uptimekumaForm,
  customapi: customapiForm,
};
