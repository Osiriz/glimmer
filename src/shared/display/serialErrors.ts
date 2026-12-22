/**
 * Serial write error classification.
 *
 * The Turing protocol has no ACK/response path, so a failing write is the
 * only signal that the link is in trouble. These markers let the caller
 * decide whether a single write can be retried (transient: e.g. device
 * temporarily busy) or whether the whole connection is gone (fatal: e.g.
 * USB unplugged, port closed by the OS).
 */

import { errorMessage } from "../diagnostics/errorMessage";

/** A write failed but the transport may still be usable (retryable). */
export class TransientWriteError extends Error {
  constructor(cause: unknown) {
    super(`transient serial write failure: ${errorMessage(cause)}`);
    this.name = "TransientWriteError";
  }
}

/** The transport is gone and must be re-established before further writes. */
export class FatalSerialError extends Error {
  constructor(cause: unknown) {
    super(`fatal serial failure: ${errorMessage(cause)}`);
    this.name = "FatalSerialError";
  }
}

/**
 * Classify a raw error thrown by a serial write/open into retryable vs. fatal.
 * Web Serial throws DOMException (NetworkError when the device is gone,
 * InvalidStateError when the port is closed). Node serialport (future
 * transport) throws SerialException. Keep the classifier in one place so the
 * ConnectionManager and SendLoop share the same policy.
 * @param error the raw error thrown by a serial write/open
 * @param options options controlling classification
 * @param options.closedByUs true when the port was closed by our own code
 * @returns a TransientWriteError (retryable) or FatalSerialError (transport gone)
 */
export function classifySerialError(
  error: unknown,
  { closedByUs = false }: { closedByUs?: boolean } = {},
): TransientWriteError | FatalSerialError {
  // Already-classified errors pass through unchanged.
  if (error instanceof FatalSerialError) return error;
  if (error instanceof TransientWriteError) return error;

  const name = error instanceof Error ? error.name : "";
  const message = errorMessage(error);

  // We closed the port ourselves (clean disconnect): not an error at all in
  // the retry sense — surface as fatal so callers stop the loop quietly.
  if (closedByUs) return new FatalSerialError(error);

  // DOMException names from Web Serial: NetworkError = device gone,
  // InvalidStateError = port closed/not open.
  if (name === "NetworkError" || name === "InvalidStateError") {
    return new FatalSerialError(error);
  }
  const nc = message.toLowerCase();
  if (nc.includes("networkerror") || nc.includes("invalidstateerror")) {
    return new FatalSerialError(error);
  }
  // Everything else (timeouts, temporary backpressure, driver hiccups) is
  // retryable — the ConnectionManager will back off and retry.
  return new TransientWriteError(error);
}

/**
 * True when an error means the Web Serial port chooser was dismissed or
 * could not be shown — "NotFoundError: No port selected by the user" (the
 * user cancelled the chooser) or "SecurityError: Must be handling a user
 * gesture to show a permission request" (requestPort called without a
 * gesture). These are deliberate user/API outcomes, not transient link
 * failures — the caller must NOT auto-reconnect in a loop after them.
 *
 * Compared by `name` string only, so it also classifies structurally
 * identical errors in Node tests where DOMException may be absent.
 * @param error the error to inspect
 * @returns true when the error means the port chooser was dismissed/cancelled
 */
export function isPortChooserDismissed(error: unknown): boolean {
  const name =
    error instanceof Error
      ? error.name
      : typeof error === "object" && error !== null && "name" in error
        ? String((error as { name: unknown }).name)
        : "";
  return name === "NotFoundError" || name === "SecurityError";
}
