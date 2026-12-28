/**
 * Client for the address of the user: one `GET`, never followed to another address, with a limit for time and size.
 *
 * The network function is injected so the client is unit-tested without a network. Every failure is reported as a
 * CustomapiError carrying only a kind, an HTTP status and a cause code, never the address, the login or a part of the
 * answer.
 */

import {
  BodyTooLargeError,
  discardBody,
  isRedirectError,
  networkCause,
  readBodyBytes,
} from "../../../core/http";
import type { FetchLike, FetchResponse } from "../../../core/http";
import { basicAuthHeader } from "../../../sourcekit/host/basicAuth";
import { SourceApiError } from "../../../sourcekit/host/polling/sourceApiError";
import { decodeXmlBytes } from "../../../sourcekit/xml";
import { AnswerError, isTooWide, readAnswer } from "../answer";
import type { Answer } from "../answer";
import { requestAddress } from "../connection";
import type { Connection, Login } from "../connection";

/**
 * Why a request failed.
 * - `network`: no (complete) answer
 * - `redirect`: an answer that leads to another address
 * - `refused`: the login is missing or wrong (401, 403)
 * - `notFound`: there is nothing at this address (404, 410)
 * - `rate`: too many requests (429)
 * - `server`: another HTTP error status
 * - `tooLarge`: more than the source reads
 * - `html`: a web page instead of data, most often a login page
 * - `shape`: neither JSON nor XML
 */
export type CustomapiErrorKind =
  "network" | "redirect" | "refused" | "notFound" | "rate" | "server" | "tooLarge" | "html" | "shape";

/** A failed request. */
export class CustomapiError extends SourceApiError<CustomapiErrorKind> {
  /** How long the API asks to wait (`Retry-After` of a 429), null without. */
  readonly retryAfterMs: number | null;

  /**
   * @param kind the failure category
   * @param status the HTTP status (0 when there was none)
   * @param causeCode why, as a code that is safe to log
   * @param retryAfterMs how long the API asks to wait
   */
  constructor(
    kind: CustomapiErrorKind,
    status: number,
    causeCode: string | null = null,
    retryAfterMs: number | null = null,
  ) {
    super("Custom API request", kind, status, causeCode);
    this.name = "CustomapiError";
    this.retryAfterMs = retryAfterMs;
  }
}

/**
 * Read a `Retry-After` header: seconds or an HTTP date.
 * @param value the header
 * @returns the wait in ms, null when there is none, it is invalid or over
 */
function retryAfter(value: string | null): number | null {
  const text = value?.trim() ?? "";
  // A date starts with the name of the day; Date.parse alone would also take "-5" for one.
  const wait = /^\d+$/.test(text)
    ? Number(text) * 1000
    : /^[a-z]{3}/i.test(text)
      ? Date.parse(text) - Date.now()
      : Number.NaN;
  return wait > 0 ? wait : null;
}

const REQUEST_TIMEOUT_MS = 10_000;
/** The largest answer that is read. */
export const ANSWER_MAX_BYTES = 2 * 1024 * 1024;
const HEADERS = {
  Accept: "application/json, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.1",
  "User-Agent": "Glimmer",
};

/**
 * The headers of a login.
 * @param login the login
 * @returns the headers, none for a token in the address
 */
export function loginHeaders(login: Login): Readonly<Record<string, string>> {
  if (login.type === "none" || login.type === "address") return {};
  if (login.type === "header") return { [login.name]: login.value };
  return { Authorization: basicAuthHeader(`${login.user}:${login.password}`) };
}

/**
 * The category of an error status.
 * @param status the HTTP status
 * @returns the kind
 */
function statusKind(status: number): CustomapiErrorKind {
  if (status === 401 || status === 403) return "refused";
  if (status === 404 || status === 410) return "notFound";
  return status === 429 ? "rate" : "server";
}

/**
 * Ask the API.
 * @param fetchFn the network function
 * @param connection the address and the login
 * @param signal aborts the request
 * @returns the answer
 * @throws CustomapiError for every failure
 */
export async function requestAnswer(
  fetchFn: FetchLike,
  connection: Connection,
  signal: AbortSignal,
): Promise<Answer> {
  let response: FetchResponse;
  try {
    response = await fetchFn(requestAddress(connection), {
      method: "GET",
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
      headers: { ...HEADERS, ...loginHeaders(connection.login) },
    });
  } catch (error) {
    // The address it leads to is neither followed nor kept.
    if (isRedirectError(error)) throw new CustomapiError("redirect", 0);
    throw new CustomapiError("network", 0, networkCause(error));
  }
  const { status, headers } = response;
  if (status < 200 || status >= 300) {
    await discardBody(response);
    const kind = statusKind(status);
    const wait = kind === "rate" ? retryAfter(headers.get("retry-after")) : null;
    throw new CustomapiError(kind, status, null, wait);
  }
  let bytes: Uint8Array;
  try {
    bytes = await readBodyBytes(response, ANSWER_MAX_BYTES);
  } catch (error) {
    if (error instanceof BodyTooLargeError) throw new CustomapiError("tooLarge", status);
    throw new CustomapiError("network", status, networkCause(error));
  }
  try {
    const answer = readAnswer(decodeXmlBytes(bytes, headers.get("content-type")));
    if (isTooWide(answer.data)) throw new CustomapiError("tooLarge", status);
    return answer;
  } catch (error) {
    if (!(error instanceof AnswerError)) throw error;
    if (error.kind === "too-complex") throw new CustomapiError("tooLarge", status);
    throw new CustomapiError(error.kind === "html" ? "html" : "shape", status);
  }
}
