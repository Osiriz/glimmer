/**
 * Network types and bounded body reading shared by the API clients. The
 * network function is injected, so the clients are unit-tested without a network.
 */

/** The part of a fetch Response the API clients need. */
export interface FetchResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly headers: { get(name: string): string | null };
  json(): Promise<unknown>;
  arrayBuffer(): Promise<ArrayBuffer>;
  /** The body stream (real responses); lets the reader stop at a size limit. */
  readonly body?: {
    getReader(): {
      read(): Promise<{ done: boolean; value?: Uint8Array | undefined }>;
      cancel(): Promise<void>;
    };
  } | null;
}

/** Request options the clients use. */
export interface FetchInit {
  readonly signal: AbortSignal;
  readonly headers?: Readonly<Record<string, string>>;
  /** HTTP method, GET when absent. */
  readonly method?: "GET" | "POST" | "DELETE";
  /** Request body (JSON text for the GraphQL, Pi-hole and AdGuard Home clients). */
  readonly body?: string;
  /** Redirect handling; "error" stops a credential header from following a redirect elsewhere. */
  readonly redirect?: "follow" | "error" | "manual";
}

/** Network function (net.fetch / fetch compatible). */
export type FetchLike = (url: string, init: FetchInit) => Promise<FetchResponse>;

/** A response body exceeded the size limit. */
export class BodyTooLargeError extends Error {
  /** Create the error. */
  constructor() {
    super("Response body too large.");
    this.name = "BodyTooLargeError";
  }
}

/**
 * Release the body of a response that is not going to be read (an error status): unread, it holds the
 * connection until garbage collection or the request's timeout.
 * @param response the response whose body is dropped
 */
export async function discardBody(response: FetchResponse): Promise<void> {
  try {
    await response.body?.getReader().cancel();
  } catch {
    // Already closed or locked: nothing to release.
  }
}

/**
 * Read a response body with a hard size limit. A declared `content-length`
 * above the limit is refused without reading; a streamed body is cancelled as
 * soon as it exceeds the limit (the header can lie or be absent for chunked
 * bodies); a response without a stream is measured after reading.
 * @param response the HTTP response
 * @param maxBytes the largest accepted body
 * @returns the body bytes
 * @throws BodyTooLargeError when the body exceeds the limit; any read error is passed through
 */
export async function readBodyBytes(response: FetchResponse, maxBytes: number): Promise<Uint8Array> {
  const declared = response.headers.get("content-length");
  if (declared !== null && Number(declared) > maxBytes) {
    await discardBody(response);
    throw new BodyTooLargeError();
  }
  const stream = response.body;
  if (!stream) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > maxBytes) throw new BodyTooLargeError();
    return bytes;
  }
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new BodyTooLargeError();
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/**
 * Read a JSON response body with a hard size limit.
 * @param response the HTTP response
 * @param maxBytes the largest accepted body
 * @returns the parsed JSON
 * @throws BodyTooLargeError when too large, SyntaxError when not JSON, any read error passed through
 */
export async function readJsonBody(response: FetchResponse, maxBytes: number): Promise<unknown> {
  return JSON.parse(new TextDecoder().decode(await readBodyBytes(response, maxBytes))) as unknown;
}

/** The error codes of Node and Chromium: nothing but capitals, digits and underscores. */
const CAUSE_CODE = /^[A-Z][A-Z0-9_]{1,59}$/;

/**
 * Why a request got no answer, as a code for the log: `ERR_CERT_AUTHORITY_INVALID` (Electron), `ECONNREFUSED` (Node),
 * `TIMEOUT`, or else the type of the error (`TypeError`: probably a bug). The message itself must never be logged: it
 * can quote the address or a header with the key.
 * @param error what the request or the reading of its answer threw
 * @returns the code, null when even the type says nothing
 */
export function networkCause(error: unknown): string | null {
  if (!(error instanceof Error)) return null;
  if (error.name === "TimeoutError") return "TIMEOUT";
  const chromium = /^net::(ERR_[A-Z0-9_]{1,55})$/.exec(error.message)?.[1];
  if (chromium !== undefined) return chromium;
  // Node's fetch says "fetch failed" and keeps the reason in `cause`.
  for (const source of [error, error.cause]) {
    if (typeof source !== "object" || source === null || !("code" in source)) continue;
    if (typeof source.code === "string" && CAUSE_CODE.test(source.code)) return source.code;
  }
  return /^[A-Za-z]{1,40}$/.test(error.name) ? error.name : null;
}

/** How Node's fetch (in the cause) and Electron's `net.fetch` say that `redirect: "error"` stopped a request. */
const REDIRECT_MESSAGES = new Set([
  "unexpected redirect",
  "Attempted to redirect, but redirect policy was 'error'",
]);

/**
 * Whether a request failed only because the answer led to another address.
 * @param error what a fetch with `redirect: "error"` threw
 * @returns true for a redirect
 */
export function isRedirectError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return [error, error.cause].some((each) => each instanceof Error && REDIRECT_MESSAGES.has(each.message));
}

/** The part of a Zod error {@link shapeCause} reads. */
interface ShapeError {
  readonly issues: readonly { readonly code?: string; readonly path: readonly PropertyKey[] }[];
}

/**
 * Where an answer does not match its schema, for the log: `at players.*.steamid (invalid_type)`. The names come from
 * the schema and never from the answer, as long as the schema has no `z.record`: values and list positions stay out.
 * @param error the error of `safeParse`
 * @returns the place and kind of the first mismatch, null without one
 */
export function shapeCause(error: ShapeError): string | null {
  const issue = error.issues[0];
  if (issue === undefined) return null;
  const path = issue.path.map((part) => (typeof part === "string" ? part : "*")).join(".");
  return `at ${path === "" ? "top" : path} (${issue.code ?? "invalid"})`.slice(0, 120);
}

/**
 * Why {@link readJsonBody} failed: an answer that is too large or no JSON has the wrong shape; everything else (a
 * timeout, an abort, a dropped connection) is a network failure.
 * @param error what it threw
 * @returns the failure category
 */
export function bodyErrorKind(error: unknown): "shape" | "network" {
  return error instanceof SyntaxError || error instanceof BodyTooLargeError ? "shape" : "network";
}
