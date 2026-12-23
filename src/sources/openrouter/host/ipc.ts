/**
 * IPC handlers of the OpenRouter content source: management key storage and start/stop of the
 * polling service together with the template view. What all template sources share (stop, view
 * position, capture, "painted" relay) is in templateSourceIpc.ts. Every handler authorizes its
 * sender and validates its arguments. The key can only ever go to the fixed OpenRouter address in
 * the API client; nothing the renderer sends names a host.
 *
 * Platform-neutral: the IPC, network, encryption and data folder come in the
 * environment (sourceEnvironment.ts), so the Docker variant registers the same
 * module.
 */

import { t } from "../../../shared/i18n/translate";
import { openrouterSource } from "../source";
import { openKeyStore } from "../../../sourcekit/host/secretStores";
import { OpenrouterService } from "./service";
import type { SourceEnvironment } from "../../../sourcekit/host/sourceEnvironment";
import { TemplateSourceIpc } from "../../../sourcekit/host/templateSourceIpc";
import type { TemplateSourceHandle, TemplateSourceOptions } from "../../../sourcekit/host/templateSourceIpc";

/**
 * Register the OpenRouter IPC channels.
 * @param options the window access, template host and logger
 * @param env the IPC, network, encryption and data folder of the platform
 * @returns a handle for power-event integration
 */
export function registerOpenrouterIpc(
  options: TemplateSourceOptions,
  env: SourceEnvironment,
): TemplateSourceHandle {
  const shared = new TemplateSourceIpc(options, env.ipc, "openrouter");
  const keyStore = openKeyStore(env, openrouterSource.secret, options.log);
  const service = new OpenrouterService({
    loadKey: () => keyStore.load(),
    fetchFn: env.fetchFn,
    // The badge in the main window shows whether real, fresh usage data is on the card.
    onCard: (card) => shared.publishCard(card, card.kind === "usage" && !card.stale),
    log: options.log,
  });

  shared.handleSecret({
    store: keyStore,
    name: "OpenRouter: key",
    // A different key may belong to another account: do not show the old numbers for it.
    afterSave: () => service.forget(),
    beforeClear: () => {
      shared.halt(service);
      service.forget();
    },
  });

  shared.handle("openrouter:start", async (budget) => {
    await shared.start(
      async () => {
        if ((await keyStore.load()) === null) throw new Error(t("error.noKey"));
      },
      () => service.start(budget),
    );
  });

  return shared.register(service);
}
