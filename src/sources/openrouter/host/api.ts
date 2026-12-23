/**
 * Client for the OpenRouter management API (`https://openrouter.ai/api/v1`), authenticated with the
 * user's own management key: `POST /analytics/query` (the daily totals of the month and the
 * per-model totals) and `GET /credits` (the balance). A normal API key is refused with 403.
 *
 * The network function is injected so the client is unit-tested without a network. The key travels
 * in a header, so every failure is reported as an OpenrouterApiError carrying only a kind, an
 * HTTP status and a cause code — never a header, a URL or a body.
 */

import type * as z from "zod";
import {
  AnalyticsResponseSchema,
  CreditsResponseSchema,
  DAY_MS,
  DailyRowSchema,
  ModelRowSchema,
  OPENROUTER_CHART_DAYS,
  OPENROUTER_MODEL_COUNT,
  lenientRows,
  utcDayStart,
  utcMonthStart,
} from "../model";
import type { UsageData } from "../model";
import { bodyErrorKind, discardBody, networkCause, readJsonBody, shapeCause } from "../../../core/http";
import type { FetchLike, FetchResponse } from "../../../core/http";
import { failureReport } from "../../../sourcekit/host/polling/failureReport";
import type { MissingSection } from "../../../sourcekit/host/polling/sectionLog";
import { SourceApiError } from "../../../sourcekit/host/polling/sourceApiError";

/** Why an OpenRouter call failed. */
export type OpenrouterErrorKind = "auth" | "scope" | "rate" | "network" | "server" | "shape";

/** A failed OpenRouter call; never contains the key. */
export class OpenrouterApiError extends SourceApiError<OpenrouterErrorKind> {
  /**
   * @param kind the failure category
   * @param status the HTTP status (0 when there was none)
   * @param causeCode why, as a code that is safe to log
   */
  constructor(kind: OpenrouterErrorKind, status: number, causeCode: string | null = null) {
    super("OpenRouter request", kind, status, causeCode);
    this.name = "OpenrouterApiError";
  }
}

/** The only host the key is ever sent to. */
const API_BASE = "https://openrouter.ai/api/v1";
const REQUEST_TIMEOUT_MS = 15_000;
/** Largest accepted body (a month of daily totals is a few KiB). */
const MAX_BODY_BYTES = 512 * 1024;
/** Upper bound of the rows of the daily query (at most 38 days are asked for). */
const DAILY_ROW_LIMIT = 100;
/** Identifies this app. */
const USER_AGENT = "Glimmer";

/**
 * A time as OpenRouter's examples write it (no milliseconds).
 * @param ms the time in epoch ms
 * @returns for example "2026-12-01T00:00:00Z"
 */
function isoTime(ms: number): string {
  return new Date(ms).toISOString().replace(".000Z", "Z");
}

/** OpenRouter client bound to one management key. */
export class OpenrouterApi {
  private readonly fetchFn: FetchLike;
  private readonly key: string;
  private readonly outerSignal: AbortSignal;
  private missingSections: MissingSection[] = [];

  /**
   * @param fetchFn the network function
   * @param key the user's management key
   * @param signal aborts the in-flight requests (service stop)
   */
  constructor(fetchFn: FetchLike, key: string, signal: AbortSignal) {
    this.fetchFn = fetchFn;
    this.key = key;
    this.outerSignal = signal;
  }

  /** @returns what the last answer lacked: the balance, or rows that could not be read */
  get missing(): readonly MissingSection[] {
    return this.missingSections;
  }

  /**
   * Fetch everything the card shows: the daily totals from the start of the month (or the last seven
   * days, whichever reaches further back) up to today, the models of the month with the highest spend,
   * and the balance. The balance is optional: a key without the right for it still gets the rest.
   * @param now the current time in epoch ms (decides which UTC day is "today")
   * @returns the validated answers
   * @throws OpenrouterApiError "auth" for 401, "scope" for 403 (not a management key), "rate" for 429,
   *   "server" for other failures, "network" without a (complete) response, "shape" for unexpected bodies
   */
  async usage(now: number): Promise<UsageData> {
    this.missingSections = [];
    const todayMs = utcDayStart(now);
    const monthMs = utcMonthStart(now);
    const end = isoTime(todayMs + DAY_MS);
    const [daily, models, balance] = await Promise.all([
      this.rows(
        "days",
        {
          metrics: ["total_usage", "request_count", "tokens_prompt", "tokens_completion"],
          granularity: "day",
          time_range: {
            start: isoTime(Math.min(monthMs, todayMs - (OPENROUTER_CHART_DAYS - 1) * DAY_MS)),
            end,
          },
          limit: DAILY_ROW_LIMIT,
        },
        DailyRowSchema,
      ),
      this.rows(
        "models",
        {
          metrics: ["total_usage", "tokens_total"],
          dimensions: ["model"],
          order_by: { field: "total_usage", direction: "desc" },
          time_range: { start: isoTime(monthMs), end },
          limit: OPENROUTER_MODEL_COUNT,
        },
        ModelRowSchema,
      ),
      this.balance(),
    ]);
    // They are noted as they fail; the log compares the order.
    this.missingSections.sort((a, b) => a.name.localeCompare(b.name));
    return { todayMs, daily, models, balance };
  }

  /**
   * One analytics query, its rows checked one by one.
   * @param name what the rows are, for the log
   * @param body the query
   * @param schema the schema of a row
   * @returns the rows that fit
   * @throws OpenrouterApiError for every failure; "shape" when there were rows and none fits
   */
  private async rows<T>(name: string, body: object, schema: z.ZodType<T>): Promise<T[]> {
    const answer = AnalyticsResponseSchema.safeParse(await this.request("/analytics/query", body));
    if (!answer.success) throw new OpenrouterApiError("shape", 200, shapeCause(answer.error));
    const raw = answer.data.data.data;
    const rows = lenientRows(schema, raw);
    if (rows === null) throw new OpenrouterApiError("shape", 200, `no usable ${name}`);
    if (rows.length < raw.length) {
      this.missingSections.push({ name, kind: "shape", report: `${raw.length - rows.length} unreadable` });
    }
    return rows;
  }

  /**
   * The credits left. Any failure of the request becomes null and is noted: the card is complete without it.
   * @returns bought minus used credits, or null
   */
  private async balance(): Promise<number | null> {
    try {
      const answer = CreditsResponseSchema.safeParse(await this.request("/credits", null));
      if (!answer.success) throw new OpenrouterApiError("shape", 200, shapeCause(answer.error));
      return answer.data.data.total_credits - answer.data.data.total_usage;
    } catch (error) {
      if (!(error instanceof OpenrouterApiError)) throw error;
      this.missingSections.push({ name: "balance", kind: error.kind, report: failureReport(error) });
      return null;
    }
  }

  /**
   * One request.
   * @param path the path below `/api/v1`
   * @param body the JSON body of a POST, null for a GET
   * @returns the parsed JSON
   * @throws OpenrouterApiError for every failure
   */
  private async request(path: string, body: object | null): Promise<unknown> {
    let response: FetchResponse;
    try {
      response = await this.fetchFn(`${API_BASE}${path}`, {
        // The key must not follow a redirect to another host.
        redirect: "error",
        signal: AbortSignal.any([this.outerSignal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
        ...(body === null ? {} : { method: "POST" as const, body: JSON.stringify(body) }),
        headers: {
          Authorization: `Bearer ${this.key}`,
          Accept: "application/json",
          "User-Agent": USER_AGENT,
          ...(body === null ? {} : { "Content-Type": "application/json" }),
        },
      });
    } catch (error) {
      throw new OpenrouterApiError("network", 0, networkCause(error));
    }
    const status = response.status;
    if (status < 200 || status >= 300) await discardBody(response);
    if (status === 401) throw new OpenrouterApiError("auth", status);
    if (status === 403) throw new OpenrouterApiError("scope", status);
    if (status === 429) throw new OpenrouterApiError("rate", status);
    if (status < 200 || status >= 300) throw new OpenrouterApiError("server", status);
    // Reading the body can still time out / abort / drop (the signal covers it): that is a
    // network failure; only a body that arrived but is not JSON (SyntaxError) is a shape problem.
    try {
      return await readJsonBody(response, MAX_BODY_BYTES);
    } catch (error) {
      throw new OpenrouterApiError(bodyErrorKind(error), status, networkCause(error));
    }
  }
}
