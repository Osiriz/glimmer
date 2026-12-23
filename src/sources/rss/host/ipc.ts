/**
 * IPC handlers of the RSS content source: the check of a feed address, start/stop of the
 * polling service together with the template view, and the card colours. There are no
 * credentials. What all template sources share (stop, view position, capture, "painted" relay)
 * is in templateSourceIpc.ts. Every handler authorizes its sender and validates its arguments;
 * the addresses typed in the renderer are normalized again here.
 *
 * Platform-neutral: the IPC and network come in the environment (sourceEnvironment.ts), so the
 * Docker variant registers the same module.
 */

import { t } from "../../../shared/i18n/translate";
import { normalizeFeedUrl } from "../model";
import { checkFeed } from "./api";
import { RssService } from "./service";
import type { SourceEnvironment } from "../../../sourcekit/host/sourceEnvironment";
import { TemplateSourceIpc } from "../../../sourcekit/host/templateSourceIpc";
import type { TemplateSourceHandle, TemplateSourceOptions } from "../../../sourcekit/host/templateSourceIpc";

/**
 * Register the RSS IPC channels.
 * @param options the window access, template host and logger
 * @param env the IPC and network of the platform
 * @returns a handle for power-event integration
 */
export function registerRssIpc(options: TemplateSourceOptions, env: SourceEnvironment): TemplateSourceHandle {
  const shared = new TemplateSourceIpc(options, env.ipc, "rss");
  const service = new RssService({
    fetchFn: env.fetchFn,
    // The badge in the main window shows whether real, fresh entries are on the card.
    onCard: (card) => shared.publishCard(card, card.body.kind === "feed" && !card.body.stale),
    log: options.log,
  });

  // The address is asked for once; it is neither logged nor kept.
  shared.handle("rss:check", (address) =>
    checkFeed(env.fetchFn, address, (report) => options.log.warn(`RSS: the feed check failed (${report}).`)),
  );

  shared.handle("rss:start", async (addresses, hue, hue2, theme, pageSeconds) => {
    // Re-validated here: the renderer is not trusted to hand over only usable addresses.
    const urls = addresses.map(normalizeFeedUrl);
    if (urls.some((url) => url === null)) throw new Error(t("error.invalidFeedUrl"));
    const unique = [...new Set(urls.filter((url) => url !== null))];
    await shared.start(null, () => service.start(unique, { hue, hue2, theme }, pageSeconds));
  });

  shared.on("rss:setStyle", (hue, hue2, theme) => service.setStyle({ hue, hue2, theme }));

  shared.on("rss:setPageSeconds", (seconds) => service.setPageSeconds(seconds));

  return shared.register(service);
}
