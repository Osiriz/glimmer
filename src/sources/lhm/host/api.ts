/**
 * Client for the "Remote Web Server" of LibreHardwareMonitor
 * (`GET http://<host>:<port>/data.json`, optional HTTP Basic Auth).
 *
 * The network function is injected so the client is unit-tested without a
 * network. The login travels in a header, so every failure is reported as an
 * LhmApiError carrying only a kind, an HTTP status and a cause code — never a header, a URL
 * or a body.
 */

import { parseLhmTree } from "../model";
import type { LhmTree } from "../model";
import { bodyErrorKind, discardBody, networkCause, readJsonBody } from "../../../core/http";
import type { FetchLike, FetchResponse } from "../../../core/http";
import { SourceApiError } from "../../../sourcekit/host/polling/sourceApiError";

/**
 * Why a call failed.
 * - `auth`: the server wants a (different) login (HTTP 401/403)
 * - `network`: no (complete) answer: the app is not running, its web server is off, wrong host/port
 * - `server`: an HTTP error status (for example while the web server starts)
 * - `shape`: an answer that is not a LibreHardwareMonitor sensor tree
 */
export type LhmErrorKind = "auth" | "network" | "server" | "shape";

/** A failed call; never contains the login. */
export class LhmApiError extends SourceApiError<LhmErrorKind> {
  /**
   * @param kind the failure category
   * @param status the HTTP status (0 when there was none)
   * @param causeCode why, as a code that is safe to log
   */
  constructor(kind: LhmErrorKind, status: number, causeCode: string | null = null) {
    super("LibreHardwareMonitor request", kind, status, causeCode);
    this.name = "LhmApiError";
  }
}

/** The server is local or in the LAN: an answer takes milliseconds. */
const REQUEST_TIMEOUT_MS = 3000;
/** The real answer is 50–500 KiB depending on the hardware; anything far bigger is not from LibreHardwareMonitor. */
const MAX_BODY_BYTES = 4 * 1024 * 1024;
/** Identifies this app. */
const USER_AGENT = "Glimmer";

/**
 * The value of a Basic Auth header.
 * @param login the stored login, `user:password`
 * @returns "Basic <base64 of the UTF-8 bytes>"
 */
export function basicAuthHeader(login: string): string {
  return `Basic ${Buffer.from(login, "utf8").toString("base64")}`;
}

/**
 * Read and parse the body with a hard size limit.
 * @param response the HTTP response
 * @returns the flattened sensor tree
 * @throws LhmApiError "shape" for an oversized, non-JSON or foreign body, "network" when reading fails
 */
async function readTree(response: FetchResponse): Promise<LhmTree> {
  const status = response.status;
  let json: unknown;
  try {
    json = await readJsonBody(response, MAX_BODY_BYTES);
  } catch (error) {
    throw new LhmApiError(bodyErrorKind(error), status, networkCause(error));
  }
  const tree = parseLhmTree(json);
  if (tree === null) throw new LhmApiError("shape", status);
  return tree;
}

/** Client bound to one server and one (optional) login. */
export class LhmApi {
  private readonly fetchFn: FetchLike;
  private readonly origin: string;
  private readonly login: string | null;
  private readonly outerSignal: AbortSignal;

  /**
   * @param fetchFn the network function
   * @param origin the normalized server origin (`http://host:port`)
   * @param login the stored login (`user:password`), null without one
   * @param signal aborts the in-flight request (service stop)
   */
  constructor(fetchFn: FetchLike, origin: string, login: string | null, signal: AbortSignal) {
    this.fetchFn = fetchFn;
    this.origin = origin;
    this.login = login;
    this.outerSignal = signal;
  }

  /**
   * Fetch the sensor tree.
   * @returns the flattened tree
   * @throws LhmApiError "auth" for HTTP 401/403, "server" for other HTTP failures, "network" without a
   *   (complete) response, "shape" for unexpected or oversized bodies
   */
  async read(): Promise<LhmTree> {
    const headers: Record<string, string> = { Accept: "application/json", "User-Agent": USER_AGENT };
    if (this.login !== null) headers["Authorization"] = basicAuthHeader(this.login);
    let response: FetchResponse;
    try {
      response = await this.fetchFn(`${this.origin}/data.json`, {
        method: "GET",
        redirect: "error",
        signal: AbortSignal.any([this.outerSignal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
        headers,
      });
    } catch (error) {
      throw new LhmApiError("network", 0, networkCause(error));
    }
    const status = response.status;
    if (status < 200 || status >= 300) await discardBody(response);
    if (status === 401 || status === 403) throw new LhmApiError("auth", status);
    if (status < 200 || status >= 300) throw new LhmApiError("server", status);
    return readTree(response);
  }
}
