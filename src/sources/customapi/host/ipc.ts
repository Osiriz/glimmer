/**
 * IPC handlers of the Custom API content source: changing a card together with its stored connection (address and login in one
 * record), the sample for the editor, start/stop of the polling service together with the template view, and the
 * card colours. What all template sources share (stop, view position, capture, "painted" relay) is in templateSourceIpc.ts. Every handler
 * authorizes its sender and validates its arguments; the address is checked here again each time it is used.
 *
 * The sample answers with values of the API: it is for the editor only and is never logged.
 *
 * Platform-neutral: the IPC, network, encryption and data folder come in the environment (sourceEnvironment.ts), so the
 * Docker variant registers the same module.
 */

import { t } from "../../../shared/i18n/translate";
import { failureReport, isCertificateFailure } from "../../../sourcekit/host/polling/failureReport";
import type { SourceEnvironment } from "../../../sourcekit/host/sourceEnvironment";
import { TemplateSourceIpc } from "../../../sourcekit/host/templateSourceIpc";
import type { TemplateSourceHandle, TemplateSourceOptions } from "../../../sourcekit/host/templateSourceIpc";
import { loginKind, readConnection } from "../connection";
import type { Connection, ConnectionProblem } from "../connection";
import type { CustomapiStatus } from "../keptCards";
import { shortened } from "../sample";
import type { SampleAnswer, SampleProblem } from "../sample";
import { CustomapiError, requestAnswer } from "./api";
import { createCardChanges } from "./cardChanges";
import { ConnectionStores } from "./connections";
import { slowPatterns } from "./limitedMatch";
import { CustomapiService } from "./service";

/** The name of a stored address in the log, which never says which card it belongs to. */
const SECRET_NAME = "Custom API: address and login";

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
  const connections = new ConnectionStores(env, options.log);
  const service = new CustomapiService({
    fetchFn: env.fetchFn,
    // The badge in the main window shows whether real, fresh data is on the card.
    onCard: (card) => shared.publishCard(card, card.body.kind === "data" && !card.body.stale),
    log: options.log,
  });
  /** The card on the display, or the one that is just being started. */
  let shown: string | null = null;
  const stored = async (id: string): Promise<Connection | ConnectionProblem | "missing"> => {
    const text = await connections.of(id).load();
    return text === null ? "missing" : readConnection(text, env.allowLoopback);
  };

  shared.handle("customapi:status", async (): Promise<CustomapiStatus> => {
    const ids = await connections.stored();
    return {
      hasKey: ids.length > 0,
      encryptionAvailable: await env.safeStorage.isAsyncEncryptionAvailable(),
      stored: ids,
      kept: env.settings.kept().map(({ id, name }) => ({ id, name })),
    };
  });
  const saveAddress = async (id: string, text: string): Promise<void> => {
    try {
      const connection = readConnection(text, env.allowLoopback);
      if (typeof connection === "string") throw new Error(connectionProblemText(connection));
      await connections.of(id).save(text);
    } catch (error) {
      throw shared.secretFailure(error, `${SECRET_NAME} could not be saved`, "error.secretNotSaved");
    }
    service.forget(id);
    options.log.info(`${SECRET_NAME} saved.`);
  };
  const deleteAddress = async (id: string): Promise<void> => {
    if (shown === id) shared.halt(service);
    service.forget(id);
    try {
      await connections.of(id).clear();
    } catch (error) {
      throw shared.secretFailure(error, `${SECRET_NAME} could not be deleted`, "error.secretNotDeleted");
    }
    options.log.info(`${SECRET_NAME} deleted.`);
  };
  shared.handle(
    "customapi:change",
    createCardChanges({ settings: env.settings, saveAddress, deleteAddress }),
  );

  const request = async (
    id: string,
    connection: Connection | ConnectionProblem | "missing",
    isStored: boolean,
    patterns: readonly string[],
  ): Promise<SampleAnswer> => {
    if (typeof connection === "string") {
      return noSample(connection === "refused" ? "address" : connection);
    }
    try {
      const { format, data } = await requestAnswer(env.fetchFn, connection, new AbortController().signal);
      if (isStored) service.sampleAnswered(id);
      const sample = shortened(data);
      const slow = slowPatterns(patterns, sample.data);
      return { ok: true, host: new URL(connection.address).host, format, ...sample, slow };
    } catch (error) {
      if (!(error instanceof CustomapiError)) throw error;
      options.log.warn(`Custom API: sample failed (${failureReport(error)}).`);
      return noSample(isCertificateFailure(error) ? "certificate" : error.kind, error.status);
    }
  };
  const ask = async (id: string, text: string | null, patterns: readonly string[]): Promise<SampleAnswer> => {
    const connection = text === null ? await stored(id) : readConnection(text, env.allowLoopback);
    const answer = await request(id, connection, text === null, patterns);
    // The page does not know what is stored, but a file says how to log in.
    return text === null && typeof connection !== "string"
      ? { ...answer, login: loginKind(connection.login) }
      : answer;
  };
  // One request at a time, in turn: two pages can have an editor open. Each ends by itself after its timeout.
  let turn: Promise<unknown> = Promise.resolve();
  shared.handle("customapi:sample", (id, text, patterns): Promise<SampleAnswer> => {
    const answer = turn.then(() => ask(id, text, patterns));
    turn = answer.catch(() => undefined);
    return answer;
  });

  shared.handle("customapi:start", async (id, setup, hue, hue2, theme, roundSection) => {
    shown = id;
    let connection: Connection | ConnectionProblem | "missing" = "missing";
    await shared.start(
      async () => {
        connection = await stored(id);
        if (connection === "missing") throw new Error(t("customapi.problem.missing"));
        if (typeof connection === "string") throw new Error(connectionProblemText(connection));
      },
      () => service.start(id, connection as Connection, setup, { hue, hue2, theme }, roundSection),
    );
  });

  shared.on("customapi:setStyle", (hue, hue2, theme, roundSection) =>
    service.setStyle({ hue, hue2, theme }, roundSection),
  );

  return shared.register(service);
}
