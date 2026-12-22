/** The failure of a source's request: a kind and an HTTP status, never an address, a key or a part of the answer. */

/** The base of the error classes of the API clients. */
export class SourceApiError<K extends string = string> extends Error {
  readonly kind: K;
  readonly status: number;

  /**
   * @param what what failed, for the message ("Unraid request")
   * @param kind the failure category
   * @param status the HTTP status (0 when there was none)
   */
  constructor(what: string, kind: K, status: number) {
    super(`${what} failed (${kind}${status ? ` ${status}` : ""})`);
    this.name = "SourceApiError";
    this.kind = kind;
    this.status = status;
  }
}
