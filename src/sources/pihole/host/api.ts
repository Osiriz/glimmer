/**
 * Client for the Pi-hole v6 REST API (`<origin>/api/...`), authenticated with a session: the
 * user's own password (or an application password) is posted once to `/api/auth`, the session
 * id it returns travels in the `X-FTL-SID` header of every further request.
 *
 * The network function is injected so the client is unit-tested without a network. The password
 * and the session id are credentials, so every failure is reported as a PiholeApiError carrying
 * only a kind and an HTTP status — never a header, a URL or a body.
 */

import { z } from "zod";
import {
  BlockingResponseSchema,
  HistoryResponseSchema,
  PIHOLE_TOP_COUNT,
  SummaryResponseSchema,
  TopClientsResponseSchema,
  TopDomainsResponseSchema,
  UpstreamsResponseSchema,
} from "../model";
import type { PiholeData } from "../model";
import { bodyErrorKind, discardBody, readJsonBody } from "../../../core/http";
import type { FetchLike, FetchResponse } from "../../../core/http";
import { SourceApiError } from "../../../sourcekit/host/polling/sourceApiError";

/** Why a Pi-hole call failed. */
export type PiholeErrorKind = "auth" | "rate" | "network" | "server" | "shape";

/** A failed Pi-hole call; never contains the password or the session id. */
export class PiholeApiError extends SourceApiError<PiholeErrorKind> {
  /**
   * @param kind the failure category
   * @param status the HTTP status (0 when there was none)
   */
  constructor(kind: PiholeErrorKind, status: number) {
    super("Pi-hole request", kind, status);
    this.name = "PiholeApiError";
  }
}

const REQUEST_TIMEOUT_MS = 8000;
/** The logout is a courtesy after the run ended: it may not hold anything up for long. */
const LOGOUT_TIMEOUT_MS = 3000;
/** The biggest answer is the history, a few KiB; anything bigger is not from a Pi-hole. */
const MAX_BODY_BYTES = 1024 * 1024;
/** Identifies this app. */
const USER_AGENT = "Glimmer";

/** The answer of `POST /api/auth`: a session that is valid or not. */
const SessionAnswerSchema = z.object({
  session: z.object({ valid: z.boolean(), sid: z.string().min(1).max(512).nullable().catch(null) }),
});

/**
 * Read the body with a hard size limit.
 * @param response the HTTP response
 * @returns the parsed JSON
 * @throws PiholeApiError "shape" for an oversized or non-JSON body, "network" when reading fails
 */
async function readJson(response: FetchResponse): Promise<unknown> {
  try {
    return await readJsonBody(response, MAX_BODY_BYTES);
  } catch (error) {
    throw new PiholeApiError(bodyErrorKind(error), response.status);
  }
}

/**
 * Sort a failed HTTP status into a kind.
 * @param status the HTTP status
 * @returns the error to throw
 */
function statusError(status: number): PiholeApiError {
  if (status === 401 || status === 403) return new PiholeApiError("auth", status);
  if (status === 429) return new PiholeApiError("rate", status);
  return new PiholeApiError("server", status);
}

/**
 * Close a session so its seat is free again (Pi-hole allows a limited number of sessions).
 * Best effort: a failure is ignored, the session ends by itself after its validity.
 * @param fetchFn the network function
 * @param origin the normalized server origin
 * @param sid the session id to close
 */
export async function closePiholeSession(fetchFn: FetchLike, origin: string, sid: string): Promise<void> {
  try {
    const response = await fetchFn(`${origin}/api/auth`, {
      method: "DELETE",
      redirect: "error",
      signal: AbortSignal.timeout(LOGOUT_TIMEOUT_MS),
      headers: { Accept: "application/json", "X-FTL-SID": sid, "User-Agent": USER_AGENT },
    });
    // The answer has no use; drop the body so the connection is released.
    await discardBody(response);
  } catch {
    // Best effort, see above.
  }
}

/** Pi-hole client bound to one server and one password; it holds the session between refreshes. */
export class PiholeApi {
  private readonly fetchFn: FetchLike;
  private readonly origin: string;
  private readonly password: string;
  private readonly outerSignal: AbortSignal;
  private sessionId: string | null;

  /**
   * @param fetchFn the network function
   * @param origin the normalized server origin (`http://host[:port]`)
   * @param password the user's Pi-hole password or application password
   * @param signal aborts the in-flight request (service stop)
   * @param sid the session id of an earlier refresh, null to log in first
   */
  constructor(fetchFn: FetchLike, origin: string, password: string, signal: AbortSignal, sid: string | null) {
    this.fetchFn = fetchFn;
    this.origin = origin;
    this.password = password;
    this.outerSignal = signal;
    this.sessionId = sid;
  }

  /**
   * The session to keep for the next refresh.
   * @returns the session id, null before the first login or after a failed one
   */
  get sid(): string | null {
    return this.sessionId;
  }

  /**
   * Fetch everything the card shows. The session is reused; when Pi-hole no longer knows it (it
   * expired, the password changed) the client logs in again once. Sections other than the
   * summary that fail become null, so one slow endpoint cannot blank the card.
   * @returns the validated answers
   * @throws PiholeApiError "auth" for a rejected password, "rate" when Pi-hole limits the logins or
   *   has no free session, "server" for other HTTP failures, "network" without a (complete) response,
   *   "shape" for unexpected, oversized or unusable bodies
   */
  async status(): Promise<PiholeData> {
    if (this.sessionId !== null) {
      try {
        return await this.fetchAll(this.sessionId);
      } catch (error) {
        if (!(error instanceof PiholeApiError && error.kind === "auth")) throw error;
        this.sessionId = null;
      }
    }
    return this.fetchAll(await this.login());
  }

  /**
   * Open a session (`POST /api/auth`).
   * @returns the new session id (also kept for the next refresh)
   * @throws PiholeApiError "auth" for a wrong password, a missing 2FA code or an answer without a session
   */
  private async login(): Promise<string> {
    let response: FetchResponse;
    try {
      response = await this.fetchFn(`${this.origin}/api/auth`, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.any([this.outerSignal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
        headers: { "Content-Type": "application/json", Accept: "application/json", "User-Agent": USER_AGENT },
        body: JSON.stringify({ password: this.password }),
      });
    } catch {
      throw new PiholeApiError("network", 0);
    }
    const status = response.status;
    // A wrong password is answered with 401 and a session that is not valid; a missing 2FA code with 400.
    if (status !== 200 && status !== 401) await discardBody(response);
    if (status === 400) throw new PiholeApiError("auth", status);
    if (status !== 200 && status !== 401) throw statusError(status);
    const answer = SessionAnswerSchema.safeParse(await readJson(response));
    if (!answer.success) throw new PiholeApiError("shape", status);
    const { valid, sid } = answer.data.session;
    if (!valid || sid === null) throw new PiholeApiError("auth", status);
    this.sessionId = sid;
    return sid;
  }

  /**
   * One authenticated GET.
   * @param path the path with its query, below `/api`
   * @param sid the session id
   * @returns the parsed JSON
   * @throws PiholeApiError for every failure
   */
  private async get(path: string, sid: string): Promise<unknown> {
    let response: FetchResponse;
    try {
      response = await this.fetchFn(`${this.origin}/api${path}`, {
        redirect: "error",
        signal: AbortSignal.any([this.outerSignal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
        headers: { Accept: "application/json", "X-FTL-SID": sid, "User-Agent": USER_AGENT },
      });
    } catch {
      throw new PiholeApiError("network", 0);
    }
    if (response.status < 200 || response.status >= 300) {
      await discardBody(response);
      throw statusError(response.status);
    }
    return readJson(response);
  }

  /**
   * One request of a section, validated by its schema.
   * @param path the path with its query, below `/api`
   * @param schema the schema of the answer
   * @param sid the session id
   * @returns the answer
   * @throws PiholeApiError for every failure, "shape" when the answer does not match
   */
  private async section<T>(path: string, schema: z.ZodType<T>, sid: string): Promise<T> {
    const parsed = schema.safeParse(await this.get(path, sid));
    if (!parsed.success) throw new PiholeApiError("shape", 200);
    return parsed.data;
  }

  /**
   * A section that may be missing: every failure but a refused session becomes null.
   * @param path the path with its query, below `/api`
   * @param schema the schema of the answer
   * @param sid the session id
   * @returns the answer, or null
   * @throws PiholeApiError "auth" (the session is no longer accepted)
   */
  private async optional<T>(path: string, schema: z.ZodType<T>, sid: string): Promise<T | null> {
    try {
      return await this.section(path, schema, sid);
    } catch (error) {
      if (error instanceof PiholeApiError && error.kind === "auth") throw error;
      return null;
    }
  }

  /**
   * Request every section at once (they are small and the server is the user's own).
   * @param sid the session id
   * @returns the answers
   */
  private async fetchAll(sid: string): Promise<PiholeData> {
    const top = `count=${PIHOLE_TOP_COUNT}`;
    const [summary, history, topBlocked, topPermitted, topClients, upstreams, blocking] = await Promise.all([
      this.section("/stats/summary", SummaryResponseSchema, sid),
      this.optional("/history", HistoryResponseSchema, sid),
      this.optional(`/stats/top_domains?blocked=true&${top}`, TopDomainsResponseSchema, sid),
      this.optional(`/stats/top_domains?blocked=false&${top}`, TopDomainsResponseSchema, sid),
      this.optional(`/stats/top_clients?${top}`, TopClientsResponseSchema, sid),
      this.optional("/stats/upstreams", UpstreamsResponseSchema, sid),
      this.optional("/dns/blocking", BlockingResponseSchema, sid),
    ]);
    return { summary, history, topBlocked, topPermitted, topClients, upstreams, blocking };
  }
}
