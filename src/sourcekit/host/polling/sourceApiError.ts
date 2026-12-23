/** The failure of a source's request: a kind, an HTTP status and a cause code, never an address, a key or a part of the answer. */

/**
 * A failure in a few words, for a message or the log.
 * @param kind the failure category
 * @param status the HTTP status (0 when there was none)
 * @param causeCode why, as a code
 * @returns for example `server 503` or `network ECONNREFUSED`
 */
export function describeFailure(kind: string, status: number, causeCode: string | null): string {
  return [kind, status === 0 ? null : String(status), causeCode].filter((part) => part !== null).join(" ");
}

/** The base of the error classes of the API clients. */
export class SourceApiError<K extends string = string> extends Error {
  readonly kind: K;
  readonly status: number;
  /** Why, as a code (`networkCause`, `shapeCause`); null when nothing more is known. */
  readonly causeCode: string | null;

  /**
   * @param what what failed, for the message ("Unraid request")
   * @param kind the failure category
   * @param status the HTTP status (0 when there was none)
   * @param causeCode why, as a code that is safe to log (never a message, an address or a value)
   */
  constructor(what: string, kind: K, status: number, causeCode: string | null = null) {
    super(`${what} failed (${describeFailure(kind, status, causeCode)})`);
    this.name = "SourceApiError";
    this.kind = kind;
    this.status = status;
    this.causeCode = causeCode;
  }
}
