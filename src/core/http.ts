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
  /** Request body (JSON text for the GraphQL and Pi-hole clients). */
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

/**
 * Why {@link readJsonBody} failed: an answer that is too large or no JSON has the wrong shape; everything else (a
 * timeout, an abort, a dropped connection) is a network failure.
 * @param error what it threw
 * @returns the failure category
 */
export function bodyErrorKind(error: unknown): "shape" | "network" {
  return error instanceof SyntaxError || error instanceof BodyTooLargeError ? "shape" : "network";
}
