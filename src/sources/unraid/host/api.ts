/**
 * Client for the Unraid GraphQL API (`POST <origin>/graphql`), authenticated with
 * the user's own API key (a key with the VIEWER role is enough).
 *
 * The network function is injected so the client is unit-tested without a
 * network. The key travels in a header, so every failure is reported as an
 * UnraidApiError carrying only a kind and an HTTP status — never a header,
 * a URL or a body.
 */

import { z } from "zod";
import { UnraidResponseSchema } from "../model";
import type { UnraidResponse } from "../model";
import { bodyErrorKind, discardBody, readJsonBody } from "../../../core/http";
import type { FetchLike, FetchResponse } from "../../../core/http";
import { SourceApiError } from "../../../sourcekit/host/polling/sourceApiError";

/** Why an Unraid call failed. */
export type UnraidErrorKind = "auth" | "network" | "server" | "shape";

/** A failed Unraid call; never contains the key. */
export class UnraidApiError extends SourceApiError<UnraidErrorKind> {
  /**
   * @param kind the failure category
   * @param status the HTTP status (0 when there was none)
   */
  constructor(kind: UnraidErrorKind, status: number) {
    super("Unraid request", kind, status);
    this.name = "UnraidApiError";
  }
}

/**
 * The dashboard query. Only fields verified against the Unraid API are listed: an unknown
 * field makes the whole GraphQL request fail, so extend it (and `buildStatusCard`) only after
 * checking the schema of a real server.
 */
export const UNRAID_QUERY = `query Dashboard {
  info { os { hostname uptime } cpu { threads } versions { core { unraid } } }
  metrics { cpu { percentTotal } memory { total used percentTotal } }
  array {
    state
    capacity { kilobytes { free used total } }
    parityCheckStatus { status progress running }
    disks { temp }
    caches { name fsSize fsFree fsUsed }
  }
  docker { containers { state } }
  vms { domains { state } }
  cpuSensors: metrics { temperature { sensors { type current { value unit } } } }
}`;

const REQUEST_TIMEOUT_MS = 8000;
/** The real answer is a few KiB; anything bigger is not from an Unraid server. */
const MAX_BODY_BYTES = 256 * 1024;
/** Identifies this app. */
const USER_AGENT = "Glimmer";
const AUTH_ERROR_CODES: ReadonlySet<string> = new Set(["UNAUTHENTICATED", "FORBIDDEN"]);

/** `{ data, errors }` of a GraphQL answer; both parts are validated further on. */
const EnvelopeSchema = z.object({
  data: z.unknown(),
  errors: z.array(z.unknown()).catch([]),
});
const ErrorCodeSchema = z.object({ extensions: z.object({ code: z.string() }) });

/**
 * Whether one of the GraphQL errors says the key is not accepted.
 * @param errors the `errors` entries of the answer
 * @returns true for UNAUTHENTICATED / FORBIDDEN
 */
function hasAuthError(errors: readonly unknown[]): boolean {
  return errors.some((error) => {
    const parsed = ErrorCodeSchema.safeParse(error);
    return parsed.success && AUTH_ERROR_CODES.has(parsed.data.extensions.code);
  });
}

/**
 * Read the body with a hard size limit.
 * @param response the HTTP response
 * @returns the parsed JSON
 * @throws UnraidApiError "shape" for an oversized or non-JSON body, "network" when reading fails
 */
async function readJson(response: FetchResponse): Promise<unknown> {
  try {
    return await readJsonBody(response, MAX_BODY_BYTES);
  } catch (error) {
    throw new UnraidApiError(bodyErrorKind(error), response.status);
  }
}

/** Unraid client bound to one server and one key. */
export class UnraidApi {
  private readonly fetchFn: FetchLike;
  private readonly origin: string;
  private readonly key: string;
  private readonly outerSignal: AbortSignal;

  /**
   * @param fetchFn the network function
   * @param origin the normalized server origin (`http://host[:port]`)
   * @param key the user's Unraid API key
   * @param signal aborts the in-flight request (service stop)
   */
  constructor(fetchFn: FetchLike, origin: string, key: string, signal: AbortSignal) {
    this.fetchFn = fetchFn;
    this.origin = origin;
    this.key = key;
    this.outerSignal = signal;
  }

  /**
   * Fetch the dashboard data. GraphQL answers HTTP 200 with `{ data, errors }`: partial
   * errors are tolerated while `data` is usable (the failed sections become null).
   * @returns the validated `data` object
   * @throws UnraidApiError "auth" for HTTP 401/403 or an UNAUTHENTICATED/FORBIDDEN error without usable
   *   data, "server" for other HTTP failures, "network" without a (complete) response, "shape" for
   *   unexpected, oversized or unusable bodies
   */
  async status(): Promise<UnraidResponse> {
    let response: FetchResponse;
    try {
      response = await this.fetchFn(`${this.origin}/graphql`, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.any([this.outerSignal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "x-api-key": this.key,
          "User-Agent": USER_AGENT,
        },
        body: JSON.stringify({ query: UNRAID_QUERY }),
      });
    } catch {
      throw new UnraidApiError("network", 0);
    }
    const status = response.status;
    if (status < 200 || status >= 300) await discardBody(response);
    if (status === 401 || status === 403) throw new UnraidApiError("auth", status);
    if (status < 200 || status >= 300) throw new UnraidApiError("server", status);
    const envelope = EnvelopeSchema.safeParse(await readJson(response));
    if (!envelope.success) throw new UnraidApiError("shape", status);
    const data = UnraidResponseSchema.safeParse(envelope.data.data);
    if (data.success) return data.data;
    throw new UnraidApiError(hasAuthError(envelope.data.errors) ? "auth" : "shape", status);
  }
}
