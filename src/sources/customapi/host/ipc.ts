/**
 * IPC handlers of the Custom API content source: the stored connection (address and login in one record), the sample
 * for the editor, start/stop of the polling service together with the template view, and the card colours. What all
 * template sources share (stop, view position, capture, "painted" relay) is in templateSourceIpc.ts. Every handler
 * authorizes its sender and validates its arguments; the address is checked here again each time it is used.
 *
 * The sample answers with values of the API: it is for the editor only and is never logged.
 *
 * Platform-neutral: the IPC, network, encryption and data folder come in the environment (sourceEnvironment.ts), so the
 * Docker variant registers the same module.
 */

import { t } from "../../../shared/i18n/translate";
import { failureReport, isCertificateFailure } from "../../../sourcekit/host/polling/failureReport";
import { openKeyStore } from "../../../sourcekit/host/secretStores";
import type { SourceEnvironment } from "../../../sourcekit/host/sourceEnvironment";
import { TemplateSourceIpc } from "../../../sourcekit/host/templateSourceIpc";
import type { TemplateSourceHandle, TemplateSourceOptions } from "../../../sourcekit/host/templateSourceIpc";
import { readConnection } from "../connection";
import type { Connection, ConnectionProblem } from "../connection";
import { shortened } from "../sample";
import type { SampleAnswer, SampleProblem } from "../sample";
import { customapiSource } from "../source";
import { CustomapiError, requestAnswer } from "./api";
import { CustomapiService } from "./service";

/**
 * A sample that could not be loaded.
 * @param problem why
 * @param status the HTTP status (0 when there was none)
 * @returns the answer
 */
function noSample(problem: SampleProblem, status = 0): SampleAnswer {
  return { ok: false, problem, status };
}

/**
 * The text of a connection that cannot be used.
 * @param problem why
 * @returns the text
 */
function connectionProblemText(problem: ConnectionProblem): string {
  return t(problem === "damaged" ? "customapi.problem.damaged" : "customapi.addressRefused");
}

/**
 * Register the Custom API IPC channels.
 * @param options the window access, template host and logger
 * @param env the IPC, network, encryption and data folder of the platform
 * @returns a handle for power-event integration
 */
export function registerCustomapiIpc(
  options: TemplateSourceOptions,
  env: SourceEnvironment,
): TemplateSourceHandle {
  const shared = new TemplateSourceIpc(options, env.ipc, "customapi");
  const store = openKeyStore(env, customapiSource.secret, options.log);
  const service = new CustomapiService({
    fetchFn: env.fetchFn,
    // The badge in the main window shows whether real, fresh data is on the card.
    onCard: (card) => shared.publishCard(card, card.body.kind === "data" && !card.body.stale),
    log: options.log,
  });
  const stored = async (): Promise<Connection | ConnectionProblem | "missing"> => {
    const text = await store.load();
    return text === null ? "missing" : readConnection(text, env.allowLoopback);
  };

  shared.handleSecret({
    store: {
      status: () => store.status(),
      clear: () => store.clear(),
      save: async (text) => {
        const connection = readConnection(text, env.allowLoopback);
        if (typeof connection === "string") throw new Error(connectionProblemText(connection));
        await store.save(text);
      },
    },
    name: "Custom API: address and login",
    afterSave: () => service.forget(),
    beforeClear: () => {
      shared.halt(service);
      service.forget();
    },
  });

  const ask = async (text: string | null): Promise<SampleAnswer> => {
    const connection = text === null ? await stored() : readConnection(text, env.allowLoopback);
    if (typeof connection === "string") {
      return noSample(connection === "refused" ? "address" : connection);
    }
    try {
      const { format, data } = await requestAnswer(env.fetchFn, connection, new AbortController().signal);
      if (text === null) service.sampleAnswered();
      return { ok: true, host: new URL(connection.address).host, format, ...shortened(data) };
    } catch (error) {
      if (!(error instanceof CustomapiError)) throw error;
      options.log.warn(`Custom API: sample failed (${failureReport(error)}).`);
      return noSample(isCertificateFailure(error) ? "certificate" : error.kind, error.status);
    }
  };
  // One request at a time, in turn: two pages can have an editor open. Each ends by itself after its timeout.
  let turn: Promise<unknown> = Promise.resolve();
  shared.handle("customapi:sample", (text): Promise<SampleAnswer> => {
    const answer = turn.then(() => ask(text));
    turn = answer.catch(() => undefined);
    return answer;
  });

  shared.handle("customapi:start", async (setup, hue, hue2, theme) => {
    let connection: Connection | ConnectionProblem | "missing" = "missing";
    await shared.start(
      async () => {
        connection = await stored();
        if (connection === "missing") throw new Error(t("customapi.notSetUp"));
        if (typeof connection === "string") throw new Error(connectionProblemText(connection));
      },
      () => service.start(connection as Connection, setup, { hue, hue2, theme }),
    );
  });

  shared.on("customapi:setStyle", (hue, hue2, theme) => service.setStyle({ hue, hue2, theme }));

  return shared.register(service);
}
