/**
 * IPC handlers of the Steam content source: API key storage and start/stop of
 * the polling service together with the template view. What all template
 * sources share (stop, view position, capture, "painted" relay) is in
 * templateSourceIpc.ts. Every handler authorizes its sender and validates its
 * arguments.
 *
 * Platform-neutral: the IPC, network, encryption and data folder come in the
 * environment (sourceEnvironment.ts), so the Docker variant registers the same
 * module.
 */

import { t } from "../../../shared/i18n/translate";
import { steamSource } from "../source";
import { openKeyStore } from "../../../sourcekit/host/secretStores";
import type { SourceEnvironment } from "../../../sourcekit/host/sourceEnvironment";
import { SteamService } from "./service";
import { TemplateSourceIpc } from "../../../sourcekit/host/templateSourceIpc";
import type { TemplateSourceHandle, TemplateSourceOptions } from "../../../sourcekit/host/templateSourceIpc";

/**
 * Register the Steam IPC channels.
 * @param options the window access, template host and logger
 * @param env the IPC, network, encryption and data folder of the platform
 * @returns a handle for power-event integration
 */
export function registerSteamIpc(
  options: TemplateSourceOptions,
  env: SourceEnvironment,
): TemplateSourceHandle {
  const shared = new TemplateSourceIpc(options, env.ipc, "steam");
  const keyStore = openKeyStore(env, steamSource.secret, options.log);
  const service = new SteamService({
    loadKey: () => keyStore.load(),
    fetchFn: env.fetchFn,
    // The badge in the main window shows whether real profile data is on the card.
    onCard: (card) => shared.publishCard(card, card.kind === "profile"),
    log: options.log,
  });

  shared.handleSecret({
    store: keyStore,
    name: "Steam: API key",
    afterSave: () => service.secretChanged(),
    beforeClear: () => {
      shared.halt(service);
      service.forget();
    },
  });

  shared.handle("steam:start", async (steamId) => {
    await shared.start(
      async () => {
        if ((await keyStore.load()) === null) throw new Error(t("error.noApiKey"));
      },
      () => service.start(steamId),
    );
  });

  return shared.register(service);
}
