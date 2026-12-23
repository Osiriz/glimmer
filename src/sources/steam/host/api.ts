/**
 * Client for the official Steam Web API (api.steampowered.com), used with the
 * user's own API key. The network function is injected so the client is
 * unit-tested without a network.
 *
 * The key travels as a query parameter (that is how the API works), so request
 * URLs must never reach a log or an error message: every failure is reported
 * as a SteamApiError carrying only a kind, an HTTP status and a cause code.
 */

import {
  BadgesResponseSchema,
  FriendListResponseSchema,
  GamesResponseSchema,
  PlayersResponseSchema,
  SUMMARY_BATCH_SIZE,
} from "../model";
import type { BadgesResponse, Game, PlayerSummary } from "../model";
import type * as z from "zod";
import { bodyErrorKind, discardBody, networkCause, readJsonBody, shapeCause } from "../../../core/http";
import type { FetchLike, FetchResponse } from "../../../core/http";
import { SourceApiError } from "../../../sourcekit/host/polling/sourceApiError";

export type { FetchLike, FetchResponse };

/** Why a Steam call failed. */
export type SteamErrorKind = "auth" | "rate" | "network" | "server" | "shape";

/** A failed Steam call; never contains the request URL or the key. */
export class SteamApiError extends SourceApiError<SteamErrorKind> {
  /**
   * @param kind the failure category
   * @param status the HTTP status (0 when there was none)
   * @param causeCode why, as a code that is safe to log
   */
  constructor(kind: SteamErrorKind, status: number, causeCode: string | null = null) {
    super("Steam request", kind, status, causeCode);
    this.name = "SteamApiError";
  }
}

const API_BASE = "https://api.steampowered.com";
const REQUEST_TIMEOUT_MS = 15_000;
/** Largest accepted response body (a big library with app info is a few MiB). */
const MAX_BODY_BYTES = 32 * 1024 * 1024;

/** Steam Web API client bound to one key. */
export class SteamApi {
  private readonly fetchFn: FetchLike;
  private readonly key: string;
  private readonly outerSignal: AbortSignal;

  /**
   * @param fetchFn the network function
   * @param key the user's Steam Web API key
   * @param signal aborts every in-flight request (service stop)
   */
  constructor(fetchFn: FetchLike, key: string, signal: AbortSignal) {
    this.fetchFn = fetchFn;
    this.key = key;
    this.outerSignal = signal;
  }

  /**
   * One GET request; returns the status and the parsed JSON body (null when
   * the body is no JSON).
   * @param path interface/method/version path
   * @param params the query parameters (the key is added here)
   * @returns the HTTP status and body
   * @throws SteamApiError for network failures, rate limiting and server errors
   */
  private async request(
    path: string,
    params: Record<string, string>,
  ): Promise<{ status: number; body: unknown }> {
    const url = new URL(`${API_BASE}/${path}/`);
    url.searchParams.set("key", this.key);
    url.searchParams.set("format", "json");
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);

    let response: FetchResponse;
    try {
      response = await this.fetchFn(url.href, {
        // The key travels in the URL: a redirect must never carry it to another host.
        redirect: "error",
        signal: AbortSignal.any([this.outerSignal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
      });
    } catch (error) {
      throw new SteamApiError("network", 0, networkCause(error));
    }
    // 429 and 5xx are decided by the status alone; other answers are read (an error body can still hold JSON).
    if (response.status === 429 || response.status >= 500) await discardBody(response);
    if (response.status === 429) throw new SteamApiError("rate", 429);
    if (response.status >= 500) throw new SteamApiError("server", response.status);
    let body: unknown = null;
    try {
      body = await readJsonBody(response, MAX_BODY_BYTES);
    } catch (error) {
      // The connection broke or timed out while the answer was read.
      if (bodyErrorKind(error) === "network") {
        throw new SteamApiError("network", response.status, networkCause(error));
      }
      // Not JSON (e.g. an HTML 403 page) or oversized: the status decides.
    }
    return { status: response.status, body };
  }

  /**
   * GET that must succeed with a valid body.
   * @param path interface/method/version path
   * @param params the query parameters
   * @param schema validates (and narrows) the body
   * @returns the parsed body
   * @throws SteamApiError "auth" for 401/403, "server" for other failures, "shape" for unexpected bodies
   */
  private async get<T>(path: string, params: Record<string, string>, schema: z.ZodType<T>): Promise<T> {
    const { status, body } = await this.request(path, params);
    if (status === 401 || status === 403) throw new SteamApiError("auth", status);
    if (status < 200 || status >= 300) throw new SteamApiError("server", status);
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new SteamApiError("shape", status, shapeCause(parsed.error));
    return parsed.data;
  }

  /**
   * Persona summaries of any number of users (batched by 100).
   * @param steamIds the SteamID64s
   * @returns the summaries Steam knows (unknown IDs are simply missing)
   */
  async players(steamIds: readonly string[]): Promise<PlayerSummary[]> {
    const batches: string[][] = [];
    for (let i = 0; i < steamIds.length; i += SUMMARY_BATCH_SIZE) {
      batches.push(steamIds.slice(i, i + SUMMARY_BATCH_SIZE));
    }
    const results = await Promise.all(
      batches.map((batch) =>
        this.get("ISteamUser/GetPlayerSummaries/v2", { steamids: batch.join(",") }, PlayersResponseSchema),
      ),
    );
    return results.flatMap((r) => r.response.players);
  }

  /**
   * Level and XP of a user.
   * @param steamId the SteamID64
   * @returns the badges response (level + XP fields)
   */
  badges(steamId: string): Promise<BadgesResponse> {
    return this.get("IPlayerService/GetBadges/v1", { steamid: steamId }, BadgesResponseSchema);
  }

  /**
   * The user's games with total playtime (empty when the game details are private).
   * @param steamId the SteamID64
   * @returns the owned games
   */
  async ownedGames(steamId: string): Promise<Game[]> {
    const r = await this.get(
      "IPlayerService/GetOwnedGames/v1",
      { steamid: steamId, include_appinfo: "1", include_played_free_games: "1" },
      GamesResponseSchema,
    );
    return r.response.games;
  }

  /**
   * The games played in the last two weeks.
   * @param steamId the SteamID64
   * @returns the recently played games
   */
  async recentGames(steamId: string): Promise<Game[]> {
    const r = await this.get(
      "IPlayerService/GetRecentlyPlayedGames/v1",
      { steamid: steamId },
      GamesResponseSchema,
    );
    return r.response.games;
  }

  /**
   * The user's friend list.
   * @param steamId the SteamID64
   * @returns the friends' SteamID64s, or null when the friend list is private
   */
  async friendIds(steamId: string): Promise<string[] | null> {
    const { status, body } = await this.request("ISteamUser/GetFriendList/v1", {
      steamid: steamId,
      relationship: "friend",
    });
    // Steam answers a friend list that is not visible (privacy setting) with
    // 401 (or 403), so both mean "private", not "invalid key". This call runs
    // in parallel with the other slow calls (badges, games): a truly invalid
    // key fails those with "auth", which rejects the whole slow load before
    // a null friend list can be cached.
    if (status === 401 || status === 403) return null;
    if (status < 200 || status >= 300) throw new SteamApiError("server", status);
    const parsed = FriendListResponseSchema.safeParse(body);
    if (!parsed.success) throw new SteamApiError("shape", status, shapeCause(parsed.error));
    return parsed.data.friendslist.friends.map((f) => f.steamid);
  }
}
