/**
 * Client for the REST API of a Beszel hub (PocketBase, `<origin>/api/collections/...`), signed in as a normal user of the
 * hub: e-mail address and password are posted once, the token they give travels in the `Authorization` header of every
 * further request. The token ends by itself after some days; the client then signs in again on its own, so the user never
 * has to do anything about it (D127).
 *
 * The network function is injected so the client is unit-tested without a network. The login and the token are
 * credentials, so every failure is reported as a BeszelApiError carrying only a kind, an HTTP status and a cause code —
 * never a header, a URL or a body.
 */

import * as z from "zod";
import { bodyErrorKind, discardBody, networkCause, readJsonBody, shapeCause } from "../../../core/http";
import type { FetchLike, FetchResponse } from "../../../core/http";
import { failureReport, isCertificateFailure } from "../../../sourcekit/host/polling/failureReport";
import type { MissingSection } from "../../../sourcekit/host/polling/sectionLog";
import { SourceApiError } from "../../../sourcekit/host/polling/sourceApiError";
import { BESZEL_HISTORY_POINTS } from "../intervals";
import type { BeszelList, BeszelListReason, BeszelOption } from "../model";
import {
  ContainerRecordSchema,
  DetailsRecordSchema,
  recordsOf,
  SmartRecordSchema,
  StatsRecordSchema,
  SystemRecordSchema,
} from "./answers";
import type { SystemDetail, SystemRecord } from "./answers";

/**
 * Why a call failed.
 * - `auth`: the hub refused the e-mail address or the password
 * - `disabled`: the hub does not accept a password alone (two-factor login, password login switched off)
 * - `session`: the token is no longer accepted
 * - `rate`: too many logins in a minute
 */
export type BeszelErrorKind = "auth" | "disabled" | "session" | "rate" | "network" | "server" | "shape";

/** A failed call; never contains the login or the token. */
export class BeszelApiError extends SourceApiError<BeszelErrorKind> {
  /**
   * @param kind the failure category
   * @param status the HTTP status (0 when there was none)
   * @param causeCode why, as a code that is safe to log
   */
  constructor(kind: BeszelErrorKind, status: number, causeCode: string | null = null) {
    super("Beszel request", kind, status, causeCode);
    this.name = "BeszelApiError";
  }
}

const REQUEST_TIMEOUT_MS = 8000;
/** The biggest answer is the history of an hour with many sensors, some hundred KiB. */
const MAX_BODY_BYTES = 4 * 1024 * 1024;
/** Identifies this app. */
const USER_AGENT = "Glimmer";
/** More records than a hub of a home network has. */
const MAX_RECORDS = 500;
/** What the graphs, the peaks and the ranges of the last hour need. */
const HISTORY_FIELDS = "created,stats.cpu,stats.mp,stats.b,stats.ns,stats.nr,stats.t,stats.g";

/** The token of the last login, shared by all clients of a hub. */
export interface BeszelSession {
  token: string | null;
}

/** The parts of a server the cards on the screen need. */
export interface DetailRequest {
  readonly stats: boolean;
  readonly history: boolean;
  readonly details: boolean;
  readonly containers: boolean;
  readonly smart: boolean;
  /** Parts no chosen card needs (the round view alone): when one fails, it is left out without a word. */
  readonly spare?: readonly ("containers" | "smart")[];
}

const TokenSchema = z.object({ token: z.string().min(1).max(8192) });
/** The error of PocketBase. A proxy in front of the hub answers with something else. */
const RefusalSchema = z.object({ message: z.string(), data: z.unknown() });

/** The question for some records of a collection. */
interface Query {
  readonly perPage: number;
  readonly fields: string;
  readonly filter?: string;
  readonly sort?: string;
}

/** Client bound to one hub and one login. */
export class BeszelApi {
  private readonly fetchFn: FetchLike;
  private readonly origin: string;
  private readonly login: string;
  private readonly outerSignal: AbortSignal;
  private readonly session: BeszelSession;
  private missingSections: MissingSection[] = [];

  /**
   * @param fetchFn the network function
   * @param origin the normalized origin of the hub (`http://host[:port]`)
   * @param login the e-mail address and the password, joined by a colon
   * @param signal aborts the in-flight requests (service stop)
   * @param session the token of an earlier login; the client keeps it up to date
   */
  constructor(
    fetchFn: FetchLike,
    origin: string,
    login: string,
    signal: AbortSignal,
    session: BeszelSession,
  ) {
    this.fetchFn = fetchFn;
    this.origin = origin;
    this.login = login;
    this.outerSignal = signal;
    this.session = session;
  }

  /** @returns the parts the last {@link detail} lacked, in a fixed order */
  get missing(): readonly MissingSection[] {
    return this.missingSections;
  }

  /**
   * The servers the user may see, with their newest summary. A token that is over is replaced by a new login.
   * @returns the servers by name
   * @throws BeszelApiError "auth" when the hub refuses the login, "disabled" when it wants more than a password, "rate"
   *   when it limits the logins, else by HTTP status, "network" or "shape"
   */
  async systems(): Promise<SystemRecord[]> {
    if (this.session.token !== null) {
      const systems = await this.systemsOfSession();
      if (systems !== null) return systems;
      this.session.token = null;
    }
    await this.signIn();
    return this.listSystems();
  }

  /**
   * The newest values of a server. A part besides the values that cannot be read becomes null, so one of them cannot
   * blank the card.
   * @param id the server
   * @param request the parts that are needed
   * @returns the answers
   * @throws BeszelApiError when the values cannot be read
   */
  async detail(id: string, request: DetailRequest): Promise<SystemDetail> {
    this.missingSections = [];
    const ofSystem = `system="${id}"`;
    const minutes = { filter: `${ofSystem}&&type="1m"`, sort: "-created" };
    const [stats, history, details, containers, smart] = await Promise.all([
      request.stats
        ? this.records("system_stats", StatsRecordSchema, { ...minutes, perPage: 1, fields: "created,stats" })
        : [],
      request.history
        ? this.optional("history", "system_stats", StatsRecordSchema, {
            ...minutes,
            perPage: BESZEL_HISTORY_POINTS,
            fields: HISTORY_FIELDS,
          })
        : null,
      request.details
        ? this.optional("details", "system_details", DetailsRecordSchema, {
            filter: ofSystem,
            perPage: 1,
            fields: "cores",
          })
        : null,
      request.containers
        ? this.part(request, "containers", "containers", ContainerRecordSchema, {
            filter: ofSystem,
            perPage: MAX_RECORDS,
            fields: "name,status,health,cpu,memory,updated",
          })
        : null,
      request.smart
        ? this.part(request, "smart", "smart_devices", SmartRecordSchema, {
            filter: ofSystem,
            perPage: MAX_RECORDS,
            fields: "name,state,temp",
          })
        : null,
    ]);
    // They are noted as they fail; the log compares the order.
    this.missingSections.sort((a, b) => a.name.localeCompare(b.name));
    return { stats: stats[0]?.stats ?? null, history, details: details?.[0] ?? null, containers, smart };
  }

  /**
   * Read the servers with the token of an earlier login.
   * @returns the servers, null when the token is over
   */
  private async systemsOfSession(): Promise<SystemRecord[] | null> {
    try {
      const systems = await this.listSystems();
      // An older hub answers a token that is over with an empty list instead of an error, so an empty list is checked.
      if (systems.length === 0) await this.checkSession();
      return systems;
    } catch (error) {
      if (error instanceof BeszelApiError && error.kind === "session") return null;
      throw error;
    }
  }

  /** @throws BeszelApiError "session" when the hub no longer accepts the token */
  private async checkSession(): Promise<void> {
    await discardBody(await this.request("/api/collections/users/auth-refresh", "POST"));
  }

  private listSystems(): Promise<SystemRecord[]> {
    return this.records("systems", SystemRecordSchema, {
      perPage: MAX_RECORDS,
      fields: "id,name,status,updated,info",
      sort: "name",
    });
  }

  /**
   * Sign in with the e-mail address and the password, and keep the token.
   * @throws BeszelApiError "auth" only when the hub itself refused the login: a card that waits for the user must not
   *   be the answer to a proxy that is in trouble
   */
  private async signIn(): Promise<void> {
    const colon = this.login.indexOf(":");
    const response = await this.send("/api/collections/users/auth-with-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identity: this.login.slice(0, colon),
        password: this.login.slice(colon + 1),
      }),
    });
    const { status } = response;
    if (status === 400) {
      const refused = RefusalSchema.safeParse(await readJson(response));
      throw new BeszelApiError(refused.success ? "auth" : "server", status);
    }
    if (status !== 200) await discardBody(response);
    // 401: the password was right, but the hub asks for a second factor. 403: it allows no login with a password.
    if (status === 401 || status === 403) throw new BeszelApiError("disabled", status);
    if (status === 429) throw new BeszelApiError("rate", status);
    if (status !== 200) throw new BeszelApiError("server", status);
    const answer = TokenSchema.safeParse(await readJson(response));
    if (!answer.success) throw new BeszelApiError("shape", status, shapeCause(answer.error));
    this.session.token = answer.data.token;
  }

  /**
   * One request without a check of its status.
   * @param path the path with its query
   * @param init the method, the body and the headers besides the usual ones
   * @param init.method the method
   * @param init.headers the headers
   * @param init.body the body
   * @returns the answer
   * @throws BeszelApiError "network" without an answer
   */
  private async send(
    path: string,
    init: {
      readonly method: "GET" | "POST";
      readonly headers: Readonly<Record<string, string>>;
      readonly body?: string;
    },
  ): Promise<FetchResponse> {
    try {
      return await this.fetchFn(`${this.origin}${path}`, {
        ...init,
        redirect: "error",
        signal: AbortSignal.any([this.outerSignal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
        headers: { Accept: "application/json", "User-Agent": USER_AGENT, ...init.headers },
      });
    } catch (error) {
      throw new BeszelApiError("network", 0, networkCause(error));
    }
  }

  /**
   * One request with the token that must succeed.
   * @param path the path with its query
   * @param method the method
   * @returns the answer
   * @throws BeszelApiError "session" when the token is not accepted, else by HTTP status
   */
  private async request(path: string, method: "GET" | "POST"): Promise<FetchResponse> {
    const response = await this.send(path, {
      method,
      headers: { Authorization: this.session.token ?? "" },
    });
    const { status } = response;
    if (status >= 200 && status < 300) return response;
    await discardBody(response);
    if (status === 401) {
      // The next refresh signs in again.
      this.session.token = null;
      throw new BeszelApiError("session", status);
    }
    throw new BeszelApiError(status === 429 ? "rate" : "server", status);
  }

  /**
   * Records of a collection.
   * @param collection the name of the collection
   * @param schema the schema of a record
   * @param query which ones, and which of their fields
   * @returns the records that match the schema
   */
  private async records<T>(collection: string, schema: z.ZodType<T>, query: Query): Promise<T[]> {
    const { perPage, ...rest } = query;
    const search = new URLSearchParams({ perPage: String(perPage), skipTotal: "1", ...rest });
    const response = await this.request(`/api/collections/${collection}/records?${search}`, "GET");
    const parsed = recordsOf(schema).safeParse(await readJson(response));
    if (!parsed.success) throw new BeszelApiError("shape", response.status, shapeCause(parsed.error));
    return parsed.data;
  }

  /**
   * The records of a part that a card or only the round view shows.
   * @param request what is asked for
   * @param name the part
   * @param collection the collection
   * @param schema what a record looks like
   * @param query which records
   * @returns the records, null when they could not be read
   */
  private async part<T>(
    request: DetailRequest,
    name: "containers" | "smart",
    collection: string,
    schema: z.ZodType<T>,
    query: Query,
  ): Promise<T[] | null> {
    if (!request.spare?.includes(name)) return this.optional(name, collection, schema, query);
    // Whatever goes wrong: a token that is over also fails the requests of the chosen cards, which sign in again.
    return this.records(collection, schema, query).catch(() => null);
  }

  /**
   * Records the card can do without.
   * @param name the name of the part, for the log
   * @param collection the name of the collection
   * @param schema the schema of a record
   * @param query which ones, and which of their fields
   * @returns the records, none when an older hub does not have the collection, null when they could not be read
   * @throws BeszelApiError "session" when the token is over
   */
  private async optional<T>(
    name: string,
    collection: string,
    schema: z.ZodType<T>,
    query: Query,
  ): Promise<T[] | null> {
    // A request of an earlier refresh that fails late must not add to the list of the current one.
    const noted = this.missingSections;
    try {
      return await this.records(collection, schema, query);
    } catch (error) {
      // A token that is over concerns every part: the next refresh signs in again and reads them all.
      if (!(error instanceof BeszelApiError) || error.kind === "session") throw error;
      if (error.status === 404) return [];
      noted.push({ name, kind: error.kind, report: failureReport(error) });
      return null;
    }
  }
}

/**
 * Read the body with a hard size limit.
 * @param response the HTTP response
 * @returns the parsed JSON
 * @throws BeszelApiError "shape" for an oversized or non-JSON body, "network" when reading fails
 */
async function readJson(response: FetchResponse): Promise<unknown> {
  try {
    return await readJsonBody(response, MAX_BODY_BYTES);
  } catch (error) {
    throw new BeszelApiError(bodyErrorKind(error), response.status, networkCause(error));
  }
}

/** What the form says to a failure of every kind; the others are "error". */
const REASONS: Readonly<Partial<Record<BeszelErrorKind, BeszelListReason>>> = {
  auth: "rejected",
  disabled: "login-disabled",
  rate: "rate-limited",
  network: "unreachable",
};

/**
 * Read the servers for the form.
 * @param api the client
 * @param onFailure told why it failed, for the log
 * @returns the servers, or the reason they could not be read
 */
export async function readSystemList(
  api: Pick<BeszelApi, "systems">,
  onFailure: (report: string) => void,
): Promise<BeszelList> {
  try {
    const systems = await api.systems();
    return { ok: true, items: systems.map(({ id, name }): BeszelOption => ({ id, name })) };
  } catch (error) {
    onFailure(failureReport(error));
    if (isCertificateFailure(error)) return { ok: false, reason: "certificate" };
    const reason = error instanceof BeszelApiError ? REASONS[error.kind] : undefined;
    return { ok: false, reason: reason ?? "error" };
  }
}
