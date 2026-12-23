/**
 * IPC handlers of the Unraid content source: API key storage and start/stop of
 * the polling service together with the template view. What all template
 * sources share (stop, view position, capture, "painted" relay) is in
 * templateSourceIpc.ts. Every handler authorizes its sender and validates its
 * arguments; the server URL typed in the renderer is reduced to its origin here again.
 *
 * Platform-neutral: the IPC, network, encryption and data folder come in the
 * environment (sourceEnvironment.ts), so the Docker variant registers the same
 * module.
 */

import { t } from "../../../shared/i18n/translate";
import { normalizeServerUrl } from "../../../sourcekit/serverUrl";
import { unraidSource } from "../source";
import { openKeyStore, openOriginBinding } from "../../../sourcekit/host/secretStores";
import type { SourceEnvironment } from "../../../sourcekit/host/sourceEnvironment";
import { TemplateSourceIpc } from "../../../sourcekit/host/templateSourceIpc";
import type { TemplateSourceHandle, TemplateSourceOptions } from "../../../sourcekit/host/templateSourceIpc";
import { UnraidService } from "./service";

/**
 * Register the Unraid IPC channels.
 * @param options the window access, template host and logger
 * @param env the IPC, network, encryption and data folder of the platform
 * @returns a handle for power-event integration
 */
export function registerUnraidIpc(
  options: TemplateSourceOptions,
  env: SourceEnvironment,
): TemplateSourceHandle {
  const shared = new TemplateSourceIpc(options, env.ipc, "unraid");
  const keyStore = openKeyStore(env, unraidSource.secret, options.log);
  const binding = openOriginBinding(env, unraidSource.secret.address);
  const service = new UnraidService({
    loadKey: () => keyStore.load(),
    fetchFn: env.fetchFn,
    // The badge in the main window shows whether real, fresh server data is on the card.
    onCard: (card) => shared.publishCard(card, card.kind === "status" && !card.stale),
    log: options.log,
  });

  shared.handleSecret({
    store: keyStore,
    binding,
    name: "Unraid: API key",
    afterSave: () => service.secretChanged(),
    beforeClear: () => {
      shared.halt(service);
      service.secretChanged();
    },
  });

  shared.handle("unraid:start", async (url) => {
    // Re-validated here: the renderer is not trusted to hand over a safe target for the key.
    const origin = normalizeServerUrl(url);
    if (origin === null) throw new Error(t("error.invalidServerUrl"));
    await shared.start(
      async () => {
        if ((await keyStore.load()) === null) throw new Error(t("error.noApiKey"));
        if (!(await binding.allows(origin))) throw new Error(t("error.otherAddress"));
      },
      () => service.start(origin),
    );
  });

  return shared.register(service);
}
