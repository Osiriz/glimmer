/**
 * Client for Discord's REST API (`https://discord.com/api/v10`), authenticated with the user's
 * own bot token. The live data comes through the gateway (gateway.ts); REST is only used for
 * what the gateway does not give: the gateway address with the identify budget, the server and
 * channel lists of the form, and the newest message of a channel when the card starts.
 *
 * The network function is injected so the client is unit-tested without a network. The token
 * travels in a header, so every failure is reported as a DiscordApiError carrying only a kind,
 * an HTTP status and a cause code — never a header, a URL or a body.
 */

import * as z from "zod";
import type { DiscordList, DiscordListReason, DiscordOption } from "../model";
import { clip, DISCORD_ID_PATTERN, DISCORD_MAX_LIST, DISCORD_MAX_NAME_LENGTH } from "../model";
import { bodyErrorKind, discardBody, networkCause, readJsonBody, shapeCause } from "../../../core/http";
import type { FetchLike, FetchResponse } from "../../../core/http";
import { failureReport } from "../../../sourcekit/host/polling/failureReport";
import { SourceApiError } from "../../../sourcekit/host/polling/sourceApiError";
import { CHANNEL_TYPE, lenientArray, WireChannelSchema, WireMessageSchema } from "./wire";
import type { WireMessage } from "./wire";

export type { FetchLike, FetchResponse };

/** Why a Discord call failed. */
export type DiscordErrorKind = "auth" | "forbidden" | "not-found" | "rate" | "network" | "server" | "shape";

/** A failed Discord call; never contains the token. */
export class DiscordApiError extends SourceApiError<DiscordErrorKind> {
  /**
   * @param kind the failure category
   * @param status the HTTP status (0 when there was none)
   * @param causeCode why, as a code that is safe to log
   */
  constructor(kind: DiscordErrorKind, status: number, causeCode: string | null = null) {
    super("Discord request", kind, status, causeCode);
    this.name = "DiscordApiError";
  }
}

const API_BASE = "https://discord.com/api/v10";
/** Discord asks bots for "DiscordBot ($url, $versionNumber)"; the app has no public address, so its name stands there. */
const USER_AGENT = "DiscordBot (Glimmer, 1)";
const REQUEST_TIMEOUT_MS = 15_000;
/** The answers are small (a list of up to 200 servers is the largest). */
const MAX_BODY_BYTES = 1024 * 1024;

/**
 * A gateway address Discord may hand out: wss:// on discord.gg or one of its subdomains, an optional port,
 * nothing else. The bot token is sent to this address (identify, resume), so no other host is accepted.
 */
export const DISCORD_GATEWAY_URL_PATTERN = /^wss:\/\/(?:[A-Za-z0-9-]+\.)*discord\.gg(?::\d+)?\/?$/;

/** The answer of GET /gateway/bot. */
const GatewayBotSchema = z.object({
  url: z.string().regex(DISCORD_GATEWAY_URL_PATTERN),
  session_start_limit: z.object({
    remaining: z.number().int().nonnegative(),
    reset_after: z.number().int().nonnegative(),
  }),
});

/** Where to connect and how many identifies are left. */
export interface GatewayInfo {
  /** The gateway address (wss://…, without query). */
  readonly url: string;
  /** Identifies left in the current 24-hour window. */
  readonly remaining: number;
  /** Milliseconds until the window resets. */
  readonly resetAfterMs: number;
}

const OptionSchema = z.object({ id: z.string().regex(DISCORD_ID_PATTERN), name: z.string().catch("") });

/**
 * A server or channel as an entry of a list in the form.
 * @param item the ID and name
 * @param item.id the ID
 * @param item.name the name
 * @returns the entry
 */
function option(item: { readonly id: string; readonly name: string | null }): DiscordOption {
  return { id: item.id, name: clip(item.name ?? "", DISCORD_MAX_NAME_LENGTH) };
}

/** Discord REST client bound to one bot token. */
export class DiscordApi {
  private readonly fetchFn: FetchLike;
  private readonly token: string;
  private readonly outerSignal: AbortSignal;

  /**
   * @param fetchFn the network function
   * @param token the user's bot token
   * @param signal aborts every in-flight request (service stop)
   */
  constructor(fetchFn: FetchLike, token: string, signal: AbortSignal) {
    this.fetchFn = fetchFn;
    this.token = token;
    this.outerSignal = signal;
  }

  /**
   * One GET request that must succeed with a valid body.
   * @param path the path below the API base
   * @param schema validates (and narrows) the body
   * @returns the parsed body
   * @throws DiscordApiError by HTTP status, "network" without a response, "shape" for unexpected bodies
   */
  private async get<T>(path: string, schema: z.ZodType<T>): Promise<T> {
    let response: FetchResponse;
    try {
      response = await this.fetchFn(`${API_BASE}${path}`, {
        headers: { Authorization: `Bot ${this.token}`, "User-Agent": USER_AGENT, Accept: "application/json" },
        // The token travels in a header: a redirect must never carry it to another host.
        redirect: "error",
        signal: AbortSignal.any([this.outerSignal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
      });
    } catch (error) {
      throw new DiscordApiError("network", 0, networkCause(error));
    }
    const status = response.status;
    if (status < 200 || status >= 300) await discardBody(response);
    if (status === 401) throw new DiscordApiError("auth", status);
    if (status === 403) throw new DiscordApiError("forbidden", status);
    if (status === 404) throw new DiscordApiError("not-found", status);
    if (status === 429) throw new DiscordApiError("rate", status);
    if (status < 200 || status >= 300) throw new DiscordApiError("server", status);
    // Reading the body can still time out / abort / drop (the signal covers it): that is a network
    // failure; only a body that arrived but is not JSON or too large is a shape problem.
    let body: unknown;
    try {
      body = await readJsonBody(response, MAX_BODY_BYTES);
    } catch (error) {
      throw new DiscordApiError(bodyErrorKind(error), status, networkCause(error));
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new DiscordApiError("shape", status, shapeCause(parsed.error));
    return parsed.data;
  }

  /**
   * The gateway address and the identify budget (checks the token, too).
   * @returns where to connect and how many identifies are left
   */
  async gateway(): Promise<GatewayInfo> {
    const body = await this.get("/gateway/bot", GatewayBotSchema);
    return {
      url: body.url.replace(/\/$/, ""),
      remaining: body.session_start_limit.remaining,
      resetAfterMs: body.session_start_limit.reset_after,
    };
  }

  /**
   * The servers the bot is in.
   * @returns the servers, sorted by name
   */
  async guilds(): Promise<DiscordOption[]> {
    const list = await this.get(`/users/@me/guilds?limit=${DISCORD_MAX_LIST}`, lenientArray(OptionSchema));
    return list.map(option).toSorted((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * The text and announcement channels of a server the bot can see.
   * @param guildId the server ID
   * @returns the channels, in the server's order
   */
  async channels(guildId: string): Promise<DiscordOption[]> {
    const list = await this.get(`/guilds/${guildId}/channels`, lenientArray(WireChannelSchema));
    return list
      .filter((channel) => channel.type === CHANNEL_TYPE.text || channel.type === CHANNEL_TYPE.announcement)
      .toSorted((a, b) => a.position - b.position)
      .slice(0, DISCORD_MAX_LIST)
      .map(option);
  }

  /**
   * The newest message of a channel.
   * @param channelId the channel ID
   * @returns the message, or null when the channel has none
   */
  async latestMessage(channelId: string): Promise<WireMessage | null> {
    const list = await this.get(`/channels/${channelId}/messages?limit=1`, lenientArray(WireMessageSchema));
    return list[0] ?? null;
  }
}

/**
 * The kind of a failure.
 * @param error what a request threw
 * @returns the failure kind; "internal" for anything that is not a DiscordApiError (a bug)
 */
export function errorKind(error: unknown): DiscordErrorKind | "internal" {
  return error instanceof DiscordApiError ? error.kind : "internal";
}

/**
 * The reason code of a failed list request.
 * @param error what the request threw
 * @returns the code the renderer words
 */
export function listReason(error: unknown): DiscordListReason {
  switch (errorKind(error)) {
    case "auth":
      return "unauthorized";
    case "forbidden":
    case "not-found":
      return "not-found";
    case "rate":
      return "rate-limited";
    case "network":
      return "unreachable";
    default:
      return "error";
  }
}

/**
 * Run a list request for the form and turn its outcome into the IPC answer.
 * @param request the request (servers or channels)
 * @param onFailure told why it failed, for the log
 * @returns the entries, or the reason they could not be read
 */
export async function readList(
  request: () => Promise<DiscordOption[]>,
  onFailure: (report: string) => void,
): Promise<DiscordList> {
  try {
    return { ok: true, items: await request() };
  } catch (error) {
    onFailure(failureReport(error));
    return { ok: false, reason: listReason(error) };
  }
}
