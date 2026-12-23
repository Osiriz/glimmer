/**
 * Client for the Unraid GraphQL API (`POST <origin>/graphql`), authenticated with
 * the user's own API key (a key with the VIEWER role is enough).
 *
 * The network function is injected so the client is unit-tested without a
 * network. The key travels in a header, so every failure is reported as an
 * UnraidApiError carrying only a kind, an HTTP status and a cause code — never a header,
 * a URL or a body.
 */

import * as z from "zod";
import { UnraidResponseSchema } from "../model";
import type { UnraidResponse } from "../model";
import { bodyErrorKind, discardBody, networkCause, readJsonBody, shapeCause } from "../../../core/http";
import type { FetchLike, FetchResponse } from "../../../core/http";
import type { MissingSection } from "../../../sourcekit/host/polling/sectionLog";
import { SourceApiError } from "../../../sourcekit/host/polling/sourceApiError";

/** Why an Unraid call failed. */
export type UnraidErrorKind = "auth" | "network" | "server" | "shape";

/** A failed Unraid call; never contains the key. */
export class UnraidApiError extends SourceApiError<UnraidErrorKind> {
  /**
   * @param kind the failure category
   * @param status the HTTP status (0 when there was none)
   * @param causeCode why, as a code that is safe to log
   */
  constructor(kind: UnraidErrorKind, status: number, causeCode: string | null = null) {
    super("Unraid request", kind, status, causeCode);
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

/** The error codes of the Unraid API that may be named in the log; any other text of the answer stays out of it. */
const KNOWN_ERROR_CODES: ReadonlySet<string> = new Set([
  ...AUTH_ERROR_CODES,
  "BAD_REQUEST",
  "BAD_USER_INPUT",
  "GRAPHQL_VALIDATION_FAILED",
  "INTERNAL_SERVER_ERROR",
]);
const SectionErrorSchema = z.object({
  path: z.tuple([z.string()], z.unknown()),
  extensions: z.object({ code: z.string() }).optional().catch(undefined),
});

/**
 * The sections the server refused or answered in an unknown form. One that is simply not there (no VM service) is no
 * failure.
 * @param raw the `data` object as it arrived
 * @param data the validated `data` object
 * @param errors the `errors` entries of the answer
 * @returns the missing sections in the order of the query
 */
function findMissing(raw: unknown, data: UnraidResponse, errors: readonly unknown[]): MissingSection[] {
  const codes = new Map<string, string>();
  for (const error of errors) {
    const parsed = SectionErrorSchema.safeParse(error);
    if (!parsed.success) continue;
    const code = parsed.data.extensions?.code ?? "";
    codes.set(parsed.data.path[0], KNOWN_ERROR_CODES.has(code) ? code : "unknown error");
  }
  const arrived = new Map(Object.entries(raw as object));
  return Object.entries(data).flatMap(([name, section]) => {
    if (section !== null) return [];
    const code = codes.get(name);
    if (code !== undefined) return [{ name, kind: code, report: code }];
    // Many servers have no readable sensors: an empty list of them is normal.
    if (name === "cpuSensors" || (arrived.get(name) ?? null) === null) return [];
    return [{ name, kind: "shape", report: "shape" }];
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
    throw new UnraidApiError(bodyErrorKind(error), response.status, networkCause(error));
  }
}

/** Unraid client bound to one server and one key. */
export class UnraidApi {
  private readonly fetchFn: FetchLike;
  private readonly origin: string;
  private readonly key: string;
  private readonly outerSignal: AbortSignal;
  private missingSections: readonly MissingSection[] = [];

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

  /** @returns the sections the last answer lacked */
  get missing(): readonly MissingSection[] {
    return this.missingSections;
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
    } catch (error) {
      throw new UnraidApiError("network", 0, networkCause(error));
    }
    const status = response.status;
    if (status < 200 || status >= 300) await discardBody(response);
    if (status === 401 || status === 403) throw new UnraidApiError("auth", status);
    if (status < 200 || status >= 300) throw new UnraidApiError("server", status);
    const envelope = EnvelopeSchema.safeParse(await readJson(response));
    if (!envelope.success) throw new UnraidApiError("shape", status, shapeCause(envelope.error));
    const data = UnraidResponseSchema.safeParse(envelope.data.data);
    if (data.success) {
      this.missingSections = findMissing(envelope.data.data, data.data, envelope.data.errors);
      return data.data;
    }
    if (hasAuthError(envelope.data.errors)) throw new UnraidApiError("auth", status);
    throw new UnraidApiError("shape", status, shapeCause(data.error));
  }
}
