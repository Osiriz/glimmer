/**
 * IPC handlers of the AdGuard Home content source: the optional login and start/stop of the
 * polling service together with the template view. What all template sources share (stop, view
 * position, capture, "painted" relay) is in templateSourceIpc.ts. Every handler authorizes its
 * sender and validates its arguments; the address typed in the renderer is reduced to its origin
 * here again, so the login can only go to the host the user named.
 *
 * Platform-neutral: the IPC, network, encryption and data folder come in the
 * environment (sourceEnvironment.ts), so the Docker variant registers the same
 * module.
 */

import { t } from "../../../shared/i18n/translate";
import { normalizeAdguardhomeUrl } from "../model";
import { adguardhomeSource } from "../source";
import { openKeyStore, openOriginBinding } from "../../../sourcekit/host/secretStores";
import { AdguardhomeService } from "./service";
import type { SourceEnvironment } from "../../../sourcekit/host/sourceEnvironment";
import { TemplateSourceIpc } from "../../../sourcekit/host/templateSourceIpc";
import type { TemplateSourceHandle, TemplateSourceOptions } from "../../../sourcekit/host/templateSourceIpc";

/**
 * Register the AdGuard Home IPC channels.
 * @param options the window access, template host and logger
 * @param env the IPC, network, encryption and data folder of the platform
 * @returns a handle for power-event integration
 */
export function registerAdguardhomeIpc(
  options: TemplateSourceOptions,
  env: SourceEnvironment,
): TemplateSourceHandle {
  const shared = new TemplateSourceIpc(options, env.ipc, "adguardhome");
  const loginStore = openKeyStore(env, adguardhomeSource.secret, options.log);
  const binding = openOriginBinding(env, adguardhomeSource.secret.address);
  // Whether the stored login belongs to the address of the running card (decided at its start).
  let loginAllowed = false;
  const service = new AdguardhomeService({
    loadLogin: async () => (loginAllowed ? loginStore.load() : null),
    fetchFn: env.fetchFn,
    // The badge in the main window shows whether real, fresh AdGuard Home data is on the card.
    onCard: (card) => shared.publishCard(card, card.kind === "status" && !card.stale),
    log: options.log,
  });

  shared.handleSecret({
    store: loginStore,
    binding,
    name: "AdGuard Home: login",
    // Until the next start says where it goes: a card that still runs must not send it to its old address.
    beforeSave: () => {
      loginAllowed = false;
    },
    afterSave: () => service.secretChanged(),
    // Deleting stops nothing: the login is optional, the next request goes out without one.
    beforeClear: () => service.secretChanged(),
  });

  shared.handle("adguardhome:start", async (url) => {
    // Re-validated here: the renderer is not trusted to hand over a safe target for the login.
    const origin = normalizeAdguardhomeUrl(url);
    if (origin === null) throw new Error(t("error.invalidAdguardhomeUrl"));
    // The login is optional, so one that belongs to another address is left out instead of stopping the start.
    await shared.start(
      async () => {
        loginAllowed = (await loginStore.load()) !== null && (await binding.allows(origin));
      },
      () => service.start(origin),
    );
  });

  return shared.register(service);
}
