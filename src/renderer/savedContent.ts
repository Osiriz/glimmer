/** Starts what the display shows once it is connected. */

import { cardSource, screenModeTitle } from "../shared/settings";
import { isViewOpen } from "./activeView";
import { logger, websiteUrlInput } from "./elements";
import { state } from "./state";
import { TEMPLATE_SOURCES } from "./templateSources";
import { loadWebsiteUrl, parseWebsiteUrl } from "./website";

/** Start the content of the saved mode once the display is connected: the
 *  website (needs a valid URL) or a template card (needs its stored key and
 *  settings; each source checks that itself). */
export async function startSavedContent(): Promise<void> {
  const mode = state.screenMode;
  if (mode === "website") {
    if (isViewOpen() || !websiteUrlInput.value.trim()) return;
    const url = parseWebsiteUrl();
    if (url) {
      logger.info("Loading the webpage from the settings automatically.");
      await loadWebsiteUrl(url);
    }
    return;
  }
  const source = cardSource(mode);
  if (source !== null && !isViewOpen()) {
    logger.info(`Starting the ${screenModeTitle(mode, [])} card from the settings automatically.`);
    await TEMPLATE_SOURCES[source].autoLoad();
  }
}
