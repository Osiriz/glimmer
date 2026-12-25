/**
 * Client for the public JSON behind a status page of Uptime Kuma (`<origin>/api/status-page/...`), the answers its own
 * page is made of. There is no login.
 *
 * The network function is injected so the client is unit-tested without a network. Every failure is reported as an
 * UptimekumaApiError carrying only a kind, an HTTP status and a cause code, never the address, the name of the page or
 * a part of the answer.
 */

import type * as z from "zod";
import { bodyErrorKind, discardBody, networkCause, readJsonBody, shapeCause } from "../../../core/http";
import type { FetchLike, FetchResponse } from "../../../core/http";
import { SourceApiError } from "../../../sourcekit/host/polling/sourceApiError";
import type { StatusPageAddress } from "../model";
import { HeartbeatResponseSchema, PageResponseSchema } from "./answers";
import type { ChecksById, PageMonitor } from "./answers";

/**
 * Why a call to Uptime Kuma failed.
 * - `network`: no (complete) answer
 * - `notFound`: there is no such status page
 * - `server`: another HTTP error status, or no answer although the server is there
 * - `shape`: an answer that is not from Uptime Kuma
 */
export type UptimekumaErrorKind = "network" | "notFound" | "server" | "shape";

/** A failed call to Uptime Kuma. */
export class UptimekumaApiError extends SourceApiError<UptimekumaErrorKind> {
  /**
   * @param kind the failure category
   * @param status the HTTP status (0 when there was none)
   * @param causeCode why, as a code that is safe to log
   */
  constructor(kind: UptimekumaErrorKind, status: number, causeCode: string | null = null) {
    super("Uptime Kuma request", kind, status, causeCode);
    this.name = "UptimekumaApiError";
  }
}

const REQUEST_TIMEOUT_MS = 8000;
/** The names of some hundred monitors. */
export const PAGE_MAX_BYTES = 1024 * 1024;
/** The checks of some hundred monitors, 100 each. */
export const HEARTBEAT_MAX_BYTES = 4 * 1024 * 1024;
/** Identifies this app. */
const USER_AGENT = "Glimmer";

/** The latest checks of a status page. */
export interface Heartbeats {
  /** Empty also for a page that does not exist. */
  readonly checks: ChecksById;
  /** The time of the server when it answered; null when it does not say. */
  readonly serverTime: number | null;
}

/** Client bound to one status page for one run of the service. */
export class UptimekumaApi {
  private readonly fetchFn: FetchLike;
  private readonly address: StatusPageAddress;
  private readonly signal: AbortSignal;

  /**
   * @param fetchFn the network function
   * @param address the status page (`parseStatusPageUrl`)
   * @param signal aborts the in-flight requests (service stop)
   */
  constructor(fetchFn: FetchLike, address: StatusPageAddress, signal: AbortSignal) {
    this.fetchFn = fetchFn;
    this.address = address;
    this.signal = signal;
  }

  /**
   * The monitors of the status page.
   * @returns the monitors in the order of the page
   * @throws UptimekumaApiError for every failure
   */
  async page(): Promise<readonly PageMonitor[]> {
    return (await this.request("", PageResponseSchema, PAGE_MAX_BYTES)).data;
  }

  /**
   * The latest checks of the monitors.
   * @returns the checks and the time of the server
   * @throws UptimekumaApiError for every failure
   */
  async heartbeats(): Promise<Heartbeats> {
    const { data, headers } = await this.request("heartbeat/", HeartbeatResponseSchema, HEARTBEAT_MAX_BYTES);
    const serverTime = Date.parse(headers.get("date") ?? "");
    return { checks: data, serverTime: Number.isNaN(serverTime) ? null : serverTime };
  }

  /**
   * One request, validated by its schema.
   * @param path what stands before the name of the page
   * @param schema the schema of the answer
   * @param maxBytes the largest accepted answer
   * @returns the answer and its headers
   * @throws UptimekumaApiError for every failure
   */
  private async request<T>(
    path: string,
    schema: z.ZodType<T>,
    maxBytes: number,
  ): Promise<{ data: T; headers: FetchResponse["headers"] }> {
    const { origin, slug } = this.address;
    let response: FetchResponse;
    try {
      response = await this.fetchFn(`${origin}/api/status-page/${path}${slug}`, {
        method: "GET",
        redirect: "error",
        signal: AbortSignal.any([this.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
        headers: { Accept: "application/json", "User-Agent": USER_AGENT },
      });
    } catch (error) {
      throw new UptimekumaApiError("network", 0, networkCause(error));
    }
    const { status, headers } = response;
    if (status < 200 || status >= 300) {
      await discardBody(response);
      throw new UptimekumaApiError(status === 404 ? "notFound" : "server", status);
    }
    let json: unknown;
    try {
      json = await readJsonBody(response, maxBytes);
    } catch (error) {
      throw new UptimekumaApiError(bodyErrorKind(error), status, networkCause(error));
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw new UptimekumaApiError("shape", status, shapeCause(parsed.error));
    return { data: parsed.data, headers };
  }
}
