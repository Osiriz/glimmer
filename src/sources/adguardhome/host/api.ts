/**
 * Client for the REST API of AdGuard Home (`<origin>/control/...`), the one its own web interface
 * uses, authenticated with HTTP Basic Auth when a user is set up.
 *
 * The network function is injected so the client is unit-tested without a network. The login
 * travels in a header, so every failure is reported as an AdguardhomeApiError carrying only a
 * kind, an HTTP status and a cause code — never a header, a URL or a body.
 */

import type * as z from "zod";
import {
  ClientsResponseSchema,
  ProtectionResponseSchema,
  StatsConfigResponseSchema,
  StatsResponseSchema,
  topClientIds,
} from "../model";
import type { AdguardhomeData, ClientsResponse, StatsResponse } from "../model";
import { bodyErrorKind, discardBody, networkCause, readJsonBody, shapeCause } from "../../../core/http";
import type { FetchInit, FetchLike, FetchResponse } from "../../../core/http";
import { basicAuthHeader } from "../../../sourcekit/host/basicAuth";
import { failureReport } from "../../../sourcekit/host/polling/failureReport";
import type { MissingSection } from "../../../sourcekit/host/polling/sectionLog";
import { SourceApiError } from "../../../sourcekit/host/polling/sourceApiError";

/**
 * Why an AdGuard Home call failed.
 * - `auth`: it wants a (different) login, or blocks this address after several wrong ones (HTTP 401/403)
 * - `network`: no (complete) answer
 * - `server`: another HTTP error status
 * - `shape`: an answer that is not from AdGuard Home
 */
export type AdguardhomeErrorKind = "auth" | "network" | "server" | "shape";

/** A failed AdGuard Home call; never contains the login. */
export class AdguardhomeApiError extends SourceApiError<AdguardhomeErrorKind> {
  /**
   * @param kind the failure category
   * @param status the HTTP status (0 when there was none)
   * @param causeCode why, as a code that is safe to log
   */
  constructor(kind: AdguardhomeErrorKind, status: number, causeCode: string | null = null) {
    super("AdGuard Home request", kind, status, causeCode);
    this.name = "AdguardhomeApiError";
  }
}

const REQUEST_TIMEOUT_MS = 8000;
/** The biggest answer is the statistics, some 10 KiB; anything far bigger is not from AdGuard Home. */
const MAX_BODY_BYTES = 1024 * 1024;
/** Identifies this app. */
const USER_AGENT = "Glimmer";
/** The period of the figures: the last 24 hours, whatever AdGuard Home is set up to keep. */
const RECENT_MS = 86_400_000;

/** What a client needs to know. */
export interface AdguardhomeApiOptions {
  /** The normalized server origin (`http://host[:port]`). */
  readonly origin: string;
  /** Aborts the in-flight requests (service stop). */
  readonly signal: AbortSignal;
  /** Clock. */
  readonly now: () => number;
}

/** AdGuard Home client bound to one server for one run of the service. */
export class AdguardhomeApi {
  private readonly fetchFn: FetchLike;
  private readonly options: AdguardhomeApiOptions;
  /** Whether the server takes a period: one that keeps less than 24 hours refuses it. */
  private takesPeriod = true;
  /** The header of the login, null without one. */
  private authorization: string | null = null;
  private missingSections: MissingSection[] = [];

  /**
   * @param fetchFn the network function
   * @param options the server, the stop signal and the clock
   */
  constructor(fetchFn: FetchLike, options: AdguardhomeApiOptions) {
    this.fetchFn = fetchFn;
    this.options = options;
  }

  /** @returns the sections the last answer lacked, in a fixed order */
  get missing(): readonly MissingSection[] {
    return this.missingSections;
  }

  /**
   * Fetch everything the card shows. The statistics are asked for alone: a wrong login then counts once
   * towards the five attempts after which AdGuard Home blocks this address, and not once per request.
   * The other sections become null when they fail, so they cannot blank the card.
   * @param login the stored login (`user:password`), null without one
   * @returns the validated answers
   * @throws AdguardhomeApiError "auth" for a refused login, "server" for other HTTP failures, "network"
   *   without a (complete) response, "shape" for unexpected, oversized or unusable bodies
   */
  async status(login: string | null): Promise<AdguardhomeData> {
    this.authorization = login === null ? null : basicAuthHeader(login);
    const missing: MissingSection[] = [];
    const stats = await this.stats();
    const readAt = this.options.now();
    const [config, protection, clients] = await Promise.all([
      this.optional(missing, "settings", this.request("/stats/config", StatsConfigResponseSchema)),
      this.optional(missing, "protection", this.request("/status", ProtectionResponseSchema)),
      this.optional(missing, "clients", this.clients(stats)),
    ]);
    // They are noted as they fail; the log compares the order.
    this.missingSections = missing.toSorted((a, b) => a.name.localeCompare(b.name));
    return { readAt, stats, config, protection, clients };
  }

  /**
   * The statistics of the last 24 hours, or of what the server keeps when that is less.
   * @returns the statistics
   * @throws AdguardhomeApiError for every failure
   */
  private async stats(): Promise<StatsResponse> {
    if (this.takesPeriod) {
      try {
        // Versions before 0.107.72 ignore the period and answer for all they keep.
        return await this.request(`/stats?recent=${RECENT_MS}`, StatsResponseSchema);
      } catch (error) {
        if (!(error instanceof AdguardhomeApiError && error.status === 400)) throw error;
        this.takesPeriod = false;
      }
    }
    return this.request("/stats", StatsResponseSchema);
  }

  /**
   * The names of the clients in the statistics.
   * @param stats the statistics
   * @returns the answer; nothing is asked when there are no clients
   * @throws AdguardhomeApiError for every failure
   */
  private async clients(stats: StatsResponse): Promise<ClientsResponse> {
    const ids = topClientIds(stats);
    if (ids.length === 0) return [];
    const body = JSON.stringify({ clients: ids.map((id) => ({ id })) });
    return this.request("/clients/search", ClientsResponseSchema, body);
  }

  /**
   * One request, validated by its schema.
   * @param path the path with its query, below `/control`
   * @param schema the schema of the answer
   * @param body the JSON to post; without one the request is a GET
   * @returns the answer
   * @throws AdguardhomeApiError for every failure
   */
  private async request<T>(path: string, schema: z.ZodType<T>, body?: string): Promise<T> {
    const { origin, signal } = this.options;
    const headers: Record<string, string> = { Accept: "application/json", "User-Agent": USER_AGENT };
    if (this.authorization !== null) headers["Authorization"] = this.authorization;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const init: FetchInit = {
      method: body === undefined ? "GET" : "POST",
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
      headers,
      ...(body === undefined ? {} : { body }),
    };
    let response: FetchResponse;
    try {
      response = await this.fetchFn(`${origin}/control${path}`, init);
    } catch (error) {
      throw new AdguardhomeApiError("network", 0, networkCause(error));
    }
    const { status } = response;
    if (status < 200 || status >= 300) {
      await discardBody(response);
      throw new AdguardhomeApiError(status === 401 || status === 403 ? "auth" : "server", status);
    }
    let json: unknown;
    try {
      json = await readJsonBody(response, MAX_BODY_BYTES);
    } catch (error) {
      throw new AdguardhomeApiError(bodyErrorKind(error), status, networkCause(error));
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw new AdguardhomeApiError("shape", status, shapeCause(parsed.error));
    return parsed.data;
  }

  /**
   * A section that may be missing: every failure but a refused login becomes null and is noted.
   * @param noted where a failure is noted
   * @param name the name of the section, for the log
   * @param section the running request
   * @returns the answer, or null
   * @throws AdguardhomeApiError "auth" (the login is no longer accepted); a bug is passed through
   */
  private async optional<T>(noted: MissingSection[], name: string, section: Promise<T>): Promise<T | null> {
    try {
      return await section;
    } catch (error) {
      if (!(error instanceof AdguardhomeApiError) || error.kind === "auth") throw error;
      noted.push({ name, kind: error.kind, report: failureReport(error) });
      return null;
    }
  }
}
