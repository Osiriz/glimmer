/**
 * IPC handlers of the Discord content source: bot token storage, the server and channel lists of
 * the form, and start/stop of the gateway service together with the template view. What all
 * template sources share (stop, view position, capture, "painted" relay) is in
 * templateSourceIpc.ts. Every handler authorizes its sender and validates its arguments; the token
 * never leaves the main process.
 *
 * Platform-neutral: the IPC, network, gateway socket, encryption and data folder come in the
 * environment (sourceEnvironment.ts), so the Docker variant registers the same
 * module.
 */

import { t } from "../../../shared/i18n/translate";
import type { DiscordList, DiscordOption } from "../model";
import { discordSource } from "../source";
import { DiscordApi, readList } from "./api";
import { DiscordService } from "./service";
import { openKeyStore } from "../../../sourcekit/host/secretStores";
import type { SourceEnvironment } from "../../../sourcekit/host/sourceEnvironment";
import { TemplateSourceIpc } from "../../../sourcekit/host/templateSourceIpc";
import type { TemplateSourceHandle, TemplateSourceOptions } from "../../../sourcekit/host/templateSourceIpc";

/** The list requests of the form are short-lived; they need no outer abort. */
const NEVER = new AbortController().signal;

/**
 * Register the Discord IPC channels.
 * @param options the window access, template host and logger
 * @param env the IPC, network, gateway socket, encryption and data folder of the platform
 * @returns a handle for power-event integration
 */
export function registerDiscordIpc(
  options: TemplateSourceOptions,
  env: SourceEnvironment,
): TemplateSourceHandle {
  const shared = new TemplateSourceIpc(options, env.ipc, "discord");
  const tokenStore = openKeyStore(env, discordSource.secret, options.log);
  const service = new DiscordService({
    loadToken: () => tokenStore.load(),
    fetchFn: env.fetchFn,
    createSocket: env.openWebSocket,
    // The badge in the main window shows whether live server data is on the card.
    onCard: (card) => shared.publishCard(card, card.kind === "server" && !card.stale),
    log: options.log,
  });

  /**
   * Run a list request with the stored token; a list that could not be read is logged with its
   * failure code (never a token or a name), because the form only shows it to the user.
   * @param what what is listed (for the log)
   * @param request the request on a client bound to the token
   * @returns the list, or why there is none
   */
  async function listWithToken(
    what: "servers" | "channels",
    request: (api: DiscordApi) => Promise<DiscordOption[]>,
  ): Promise<DiscordList> {
    const token = await tokenStore.load();
    const failed = (report: string): void =>
      options.log.warn(`Discord: the ${what} list could not be read (${report}).`);
    if (token === null) {
      failed("no-token");
      return { ok: false, reason: "no-token" };
    }
    return readList(() => request(new DiscordApi(env.fetchFn, token, NEVER)), failed);
  }

  /** Close the connection and forget what it showed. */
  function dropConnection(): void {
    shared.halt(service);
    service.forget();
  }

  shared.handleSecret({
    store: tokenStore,
    name: "Discord: bot token",
    // A running connection uses the old token: close it, the next start uses the new one.
    beforeSave: dropConnection,
    beforeClear: dropConnection,
  });

  shared.handle("discord:guilds", () => listWithToken("servers", (api) => api.guilds()));

  shared.handle("discord:channels", (guildId) => listWithToken("channels", (api) => api.channels(guildId)));

  shared.handle("discord:start", async (guildId, channelId) => {
    await shared.start(
      async () => {
        if ((await tokenStore.load()) === null) throw new Error(t("error.noBotToken"));
      },
      () => service.start(guildId, channelId === "" ? null : channelId),
    );
  });

  return shared.register(service);
}
