/**
 * IPC handlers of the LibreHardwareMonitor content source: the optional Basic
 * Auth login, start/stop of the polling service together with the template view,
 * and the card colours. What all template sources share (stop, view position,
 * capture, "painted" relay) is in templateSourceIpc.ts. Every handler authorizes
 * its sender and validates its arguments; the host and port typed in the
 * renderer are turned into an origin here again.
 *
 * Platform-neutral: the IPC, network, encryption and data folder come in the
 * environment (sourceEnvironment.ts), so the Docker variant registers the same
 * module.
 */

import { t } from "../../../shared/i18n/translate";
import { normalizeLhmEndpoint } from "../model";
import { lhmSource } from "../source";
import { openKeyStore, openOriginBinding } from "../../../sourcekit/host/secretStores";
import { LhmService } from "./service";
import type { SourceEnvironment } from "../../../sourcekit/host/sourceEnvironment";
import { TemplateSourceIpc } from "../../../sourcekit/host/templateSourceIpc";
import type { TemplateSourceHandle, TemplateSourceOptions } from "../../../sourcekit/host/templateSourceIpc";

/**
 * Register the LibreHardwareMonitor IPC channels.
 * @param options the window access, template host and logger
 * @param env the IPC, network, encryption and data folder of the platform
 * @returns a handle for power-event integration
 */
export function registerLhmIpc(options: TemplateSourceOptions, env: SourceEnvironment): TemplateSourceHandle {
  const shared = new TemplateSourceIpc(options, env.ipc, "lhm");
  const loginStore = openKeyStore(env, lhmSource.secret, options.log);
  const binding = openOriginBinding(env, lhmSource.secret.address);
  // Whether the stored login belongs to the address of the running card (decided at its start).
  let loginAllowed = false;
  const service = new LhmService({
    loadLogin: async () => (loginAllowed ? loginStore.load() : null),
    // In the exe this is net.fetch: system proxy settings apply, local hosts bypass them.
    fetchFn: env.fetchFn,
    // The badge in the main window shows whether live, fresh sensor data is on the card.
    onCard: (card) => shared.publishCard(card, card.body.kind === "status" && !card.body.stale),
    log: options.log,
  });

  shared.handleSecret({
    store: loginStore,
    binding,
    name: "LibreHardwareMonitor: login",
    // Until the next start says where it goes: a card that still runs must not send it to its old address.
    beforeSave: () => {
      loginAllowed = false;
    },
    afterSave: () => service.secretChanged(),
    // Deleting stops nothing: the login is optional, the next request goes out without one.
    beforeClear: () => service.secretChanged(),
  });

  shared.handle("lhm:start", async (host, port, hue, hue2, theme, layout, history) => {
    // Re-validated here: the renderer is not trusted to hand over a safe target for the login.
    const origin = normalizeLhmEndpoint(host, port);
    if (origin === null) throw new Error(t("error.invalidHostPort"));
    // A server that is not running yet is no reason to refuse: that is the normal case at autostart (waiting card).
    // The login is optional, so one that belongs to another address is left out instead of stopping the start.
    await shared.start(
      async () => {
        loginAllowed = (await loginStore.load()) !== null && (await binding.allows(origin));
      },
      () => service.start(origin, { hue, hue2, theme }, layout, history),
    );
  });

  shared.on("lhm:setStyle", (hue, hue2, theme) => service.setStyle({ hue, hue2, theme }));

  shared.on("lhm:setLayout", (layout) => service.setLayout(layout));

  shared.on("lhm:setHistory", (history) => service.setHistory(history));

  return shared.register(service);
}
