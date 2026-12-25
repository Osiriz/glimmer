/**
 * IPC handlers of the Uptime Kuma content source: start/stop of the polling service together with the template view, and
 * the card colours. There are no credentials. What all template sources share (stop, view position, capture, "painted"
 * relay) is in templateSourceIpc.ts. Every handler authorizes its sender and validates its arguments; the address typed
 * in the renderer is reduced to the server and the name of the page here again.
 *
 * Platform-neutral: the IPC and network come in the environment (sourceEnvironment.ts), so the Docker variant registers
 * the same module.
 */

import { t } from "../../../shared/i18n/translate";
import type { SourceEnvironment } from "../../../sourcekit/host/sourceEnvironment";
import { TemplateSourceIpc } from "../../../sourcekit/host/templateSourceIpc";
import type { TemplateSourceHandle, TemplateSourceOptions } from "../../../sourcekit/host/templateSourceIpc";
import { parseStatusPageUrl } from "../model";
import { UptimekumaService } from "./service";

/**
 * Register the Uptime Kuma IPC channels.
 * @param options the window access, template host and logger
 * @param env the IPC and network of the platform
 * @returns a handle for power-event integration
 */
export function registerUptimekumaIpc(
  options: TemplateSourceOptions,
  env: SourceEnvironment,
): TemplateSourceHandle {
  const shared = new TemplateSourceIpc(options, env.ipc, "uptimekuma");
  const service = new UptimekumaService({
    fetchFn: env.fetchFn,
    // The badge in the main window shows whether real, fresh data is on the card.
    onCard: (card) => shared.publishCard(card, card.body.kind === "status" && !card.body.stale),
    log: options.log,
  });

  shared.handle("uptimekuma:start", async (url, hue, hue2, theme) => {
    // Re-validated here: the renderer is not trusted to hand over only usable addresses.
    const address = parseStatusPageUrl(url);
    if (address === null) throw new Error(t("uptimekuma.urlInvalid"));
    await shared.start(null, () => service.start(address, { hue, hue2, theme }));
  });

  shared.on("uptimekuma:setStyle", (hue, hue2, theme) => service.setStyle({ hue, hue2, theme }));

  return shared.register(service);
}
