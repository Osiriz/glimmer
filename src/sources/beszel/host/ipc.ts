/**
 * IPC handlers of the Beszel content source: the login, the list of the servers for the form, start/stop of the polling
 * service together with the template view, and the look of the card. What all template sources share (stop, view position,
 * capture, "painted" relay) is in templateSourceIpc.ts. Every handler authorizes its sender and validates its arguments;
 * the address typed in the renderer is reduced to its origin here again, so the login can only go to the hub the user
 * named.
 *
 * Platform-neutral: the IPC, network, encryption and data folder come in the environment (sourceEnvironment.ts), so the
 * Docker variant registers the same module.
 */

import { t } from "../../../shared/i18n/translate";
import { openKeyStore, openOriginBinding } from "../../../sourcekit/host/secretStores";
import type { SourceEnvironment } from "../../../sourcekit/host/sourceEnvironment";
import { TemplateSourceIpc } from "../../../sourcekit/host/templateSourceIpc";
import type { TemplateSourceHandle, TemplateSourceOptions } from "../../../sourcekit/host/templateSourceIpc";
import { normalizeBeszelUrl } from "../model";
import type { BeszelList, BeszelListReason } from "../model";
import { beszelSource } from "../source";
import { readSystemList } from "./api";
import { BeszelService } from "./service";

/** The request of the form is short-lived; it needs no outer abort. */
const NEVER = new AbortController().signal;

/**
 * Turn the typed address into the origin of the hub.
 * @param url the text of the form
 * @returns the origin
 * @throws Error when it is no address
 */
function originOf(url: string): string {
  const origin = normalizeBeszelUrl(url);
  if (origin === null) throw new Error(t("error.invalidServerUrl"));
  return origin;
}

/**
 * Register the Beszel IPC channels.
 * @param options the window access, template host and logger
 * @param env the IPC, network, encryption and data folder of the platform
 * @returns a handle for power-event integration
 */
export function registerBeszelIpc(
  options: TemplateSourceOptions,
  env: SourceEnvironment,
): TemplateSourceHandle {
  const shared = new TemplateSourceIpc(options, env.ipc, "beszel");
  const loginStore = openKeyStore(env, beszelSource.secret, options.log);
  const binding = openOriginBinding(env, beszelSource.secret.address);
  const service = new BeszelService({
    loadLogin: () => loginStore.load(),
    fetchFn: env.fetchFn,
    isRound: env.isRound,
    // The badge in the main window shows whether real, fresh data is on the card.
    onCard: (card) => shared.publishCard(card, card.body.kind === "status" && !card.body.stale),
    log: options.log,
  });

  /**
   * A list that could not be read; the log gets the code only.
   * @param reason why
   * @returns the answer to the form
   */
  function noList(reason: BeszelListReason): BeszelList {
    logFailure(reason);
    return { ok: false, reason };
  }

  /**
   * Log why the list could not be read (the form only shows it to the user).
   * @param report the failure without secrets, addresses or names
   */
  function logFailure(report: string): void {
    options.log.warn(`Beszel: the server list could not be read (${report}).`);
  }

  shared.handleSecret({
    store: loginStore,
    binding,
    name: "Beszel: login",
    // A card that still runs must not send the new login to its old address: the next start says where it goes.
    beforeSave: () => shared.halt(service),
    afterSave: () => service.secretChanged(),
    beforeClear: () => {
      shared.halt(service);
      service.secretChanged();
    },
  });

  shared.handle("beszel:systems", async (url) => {
    const origin = originOf(url);
    const login = await loginStore.load();
    if (login === null) return noList("no-login");
    if (!(await binding.allows(origin))) return noList("other-address");
    return readSystemList(service.client(origin, login, NEVER), logFailure);
  });

  shared.handle("beszel:start", async (url, systemId, hue, hue2, theme, layout, history) => {
    const origin = originOf(url);
    if (systemId === "") throw new Error(t("beszel.pickSystemFirst"));
    await shared.start(
      async () => {
        if ((await loginStore.load()) === null) throw new Error(t("beszel.loginMissing"));
        if (!(await binding.allows(origin))) throw new Error(t("error.otherAddress"));
      },
      () => service.start({ origin, systemId }, { hue, hue2, theme }, layout, history),
    );
  });

  shared.on("beszel:setStyle", (hue, hue2, theme) => service.setStyle({ hue, hue2, theme }));

  shared.on("beszel:setLayout", (layout) => service.setLayout(layout));

  shared.on("beszel:setHistory", (history) => service.setHistory(history));

  return shared.register(service);
}
