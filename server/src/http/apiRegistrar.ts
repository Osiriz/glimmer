/**
 * The HTTP form of the IPC channels. The page calls the channels of the source
 * modules that hold a secret or answer a question (`steam:saveSecret`, `weather:search`, `discord:guilds`, …) as
 * `POST /api/<channel>` with the argument list as a JSON array (a form sends a secret as `{args, settings}`, see
 * `apiRoutes.ts`). The modules are the ones of the exe, and so are their
 * schemas: the arguments are checked with `IpcArgsSchemas` here and once more by the module itself.
 *
 * Only the channels in {@link WEB_CHANNELS} are reachable. What starts and stops a source (`<name>:start`, `capture`,
 * `setStyle`, …) is the server's own business, driven by the settings. A secret can be saved and deleted, never read:
 * `<name>:status` answers with two booleans (and which own cards have an address), and the answer is cut down to those.
 */

import * as z from "zod";
import { tryParseIpcArgs } from "../../../src/shared/ipc";
import { redactPaths } from "../../../src/shared/diagnostics/redactPaths";
import type { IpcChannel } from "../../../src/shared/ipc";
import { SECRET_MODES } from "../../../src/sources/registry";
import type { SecretMode } from "../../../src/sources/registry";
import { OwnCardIdSchema } from "../../../src/sources/customapi/ownCards";
import type { ApplyOutcome } from "../sources/contentController";
import type { ServerScreenMode } from "../sources/sourceTable";
import { errorMessage } from "../../../src/shared/diagnostics/errorMessage";

/** The sources whose secret the page saves by itself; the address of an own card comes with the card (ownCardRoute.ts). */
type OwnSecretMode = Exclude<SecretMode, "customapi">;

/** The channels the page may call, and for the ones that change a secret, the source it belongs to. */
const SECRET_CHANNELS: ReadonlyMap<string, OwnSecretMode> = new Map(
  SECRET_MODES.filter((mode): mode is OwnSecretMode => mode !== "customapi").flatMap((mode) => [
    [`${mode}:saveSecret`, mode] as const,
    [`${mode}:clearSecret`, mode] as const,
  ]),
);

/** The channels that ask something, and those of the calendars, which answer like a question. */
const QUERY_CHANNELS: readonly IpcChannel[] = [
  ...SECRET_MODES.map((mode) => `${mode}:status` as const),
  "weather:search",
  "rss:check",
  // They store or delete the address or file of one calendar; the page saves the list right after.
  "calendar:add",
  "calendar:import",
  "calendar:remove",
  "discord:guilds",
  "discord:channels",
  // The values of the API are for whoever sets up its cards; the login in the argument is never sent back.
  "customapi:sample",
];

/** Every channel of the page. */
export const WEB_CHANNELS: readonly IpcChannel[] = [
  ...SECRET_CHANNELS.keys(),
  ...QUERY_CHANNELS,
] as IpcChannel[];

/**
 * What a status answer may contain: two booleans and the ids of the own cards with an address, nothing else (a path or
 * a stray secret is cut off).
 */
export const StatusAnswerSchema = z.object({
  hasKey: z.boolean(),
  encryptionAvailable: z.boolean(),
  stored: z.array(OwnCardIdSchema).optional(),
});

/** An answer of the API. */
export interface ApiResult {
  readonly status: number;
  readonly body: Readonly<Record<string, unknown>>;
}

/** What the registrar calls. */
export interface ApiDeps {
  /** Call a channel of the source modules as the server. */
  readonly invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
  /** A secret changed: the source is started again when it is the one on the display. */
  readonly secretChanged: (mode: ServerScreenMode) => Promise<ApplyOutcome>;
  /** Something changed that other pages should hear about. */
  readonly changed: () => void;
  readonly log: { warn(message: string): void };
}

/**
 * A short description of an error for the answer. The modules never put a secret or an address into one; a system
 * error quotes a path (`open '/data/…'`), which the page must not learn.
 * @param error the thrown value
 * @returns its message with the paths masked
 */
function describeError(error: unknown): string {
  return redactPaths(errorMessage(error));
}

/**
 * Whether a channel is one the page may call.
 * @param channel the channel from the request
 * @returns true for a channel of {@link WEB_CHANNELS}
 */
export function isWebChannel(channel: string): channel is IpcChannel {
  return (WEB_CHANNELS as readonly string[]).includes(channel);
}

/**
 * Call a channel for the page.
 * @param deps the modules and the hooks
 * @param channel the channel from the request path
 * @param body the parsed JSON body: the argument list
 * @returns the answer: 404 for a channel the page may not call, 400 for arguments the schema refuses, 422 when the
 *   module refuses the call (its message is safe to show)
 */
export async function callChannel(deps: ApiDeps, channel: string, body: unknown): Promise<ApiResult> {
  if (!isWebChannel(channel)) return { status: 404, body: { ok: false, error: "unknownChannel" } };
  const args = Array.isArray(body) ? tryParseIpcArgs(channel, body) : null;
  if (args === null) return { status: 400, body: { ok: false, error: "invalidArguments" } };
  let result: unknown;
  try {
    result = await deps.invoke(channel, ...args);
  } catch (error) {
    // What a question of the page fails with (an address that does not answer) is for the page only.
    if (SECRET_CHANNELS.has(channel)) deps.log.warn(`${channel} failed (${describeError(error)}).`);
    return { status: 422, body: { ok: false, error: describeError(error) } };
  }
  if (channel.endsWith(":status")) {
    const status = StatusAnswerSchema.safeParse(result);
    return status.success
      ? { status: 200, body: { ok: true, result: status.data } }
      : { status: 502, body: { ok: false, error: "invalidAnswer" } };
  }
  const mode = SECRET_CHANNELS.get(channel);
  if (mode === undefined) return { status: 200, body: { ok: true, result: result ?? null } };
  const outcome = await deps.secretChanged(mode);
  deps.changed();
  return { status: 200, body: { ok: true, outcome } };
}
