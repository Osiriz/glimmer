/**
 * IPC handlers of the Pi-hole content source: password storage and start/stop of the polling
 * service together with the template view. What all template sources share (stop, view position,
 * capture, "painted" relay) is in templateSourceIpc.ts. Every handler authorizes its sender and
 * validates its arguments; the address typed in the renderer is reduced to its origin here again,
 * so the password can only go to the host the user named.
 *
 * Platform-neutral: the IPC, network, encryption and data folder come in the
 * environment (sourceEnvironment.ts), so the Docker variant registers the same
 * module.
 */

import { t } from "../../../shared/i18n/translate";
import { normalizePiholeUrl } from "../model";
import { piholeSource } from "../source";
import { openKeyStore, openOriginBinding } from "../../../sourcekit/host/secretStores";
import { PiholeService } from "./service";
import type { SourceEnvironment } from "../../../sourcekit/host/sourceEnvironment";
import { TemplateSourceIpc } from "../../../sourcekit/host/templateSourceIpc";
import type { TemplateSourceHandle, TemplateSourceOptions } from "../../../sourcekit/host/templateSourceIpc";

/**
 * Register the Pi-hole IPC channels.
 * @param options the window access, template host and logger
 * @param env the IPC, network, encryption and data folder of the platform
 * @returns a handle for power-event integration
 */
export function registerPiholeIpc(
  options: TemplateSourceOptions,
  env: SourceEnvironment,
): TemplateSourceHandle {
  const shared = new TemplateSourceIpc(options, env.ipc, "pihole");
  const passwordStore = openKeyStore(env, piholeSource.secret, options.log);
  const binding = openOriginBinding(env, piholeSource.secret.address);
  const service = new PiholeService({
    loadPassword: () => passwordStore.load(),
    fetchFn: env.fetchFn,
    // The badge in the main window shows whether real, fresh Pi-hole data is on the card.
    onCard: (card) => shared.publishCard(card, card.kind === "status" && !card.stale),
    log: options.log,
  });

  shared.handleSecret({
    store: passwordStore,
    binding,
    name: "Pi-hole: password",
    afterSave: () => service.secretChanged(),
    beforeClear: () => {
      shared.halt(service);
      service.secretChanged();
    },
  });

  shared.handle("pihole:start", async (url) => {
    // Re-validated here: the renderer is not trusted to hand over a safe target for the password.
    const origin = normalizePiholeUrl(url);
    if (origin === null) throw new Error(t("error.invalidPiholeUrl"));
    await shared.start(
      async () => {
        if ((await passwordStore.load()) === null) throw new Error(t("error.noPassword"));
        if (!(await binding.allows(origin))) throw new Error(t("error.otherAddress"));
      },
      () => service.start(origin),
    );
  });

  return shared.register(service);
}
