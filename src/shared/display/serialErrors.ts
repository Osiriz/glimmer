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

/**
 * The text of a cause with its kind: Web Serial tells "NetworkError" and "InvalidStateError" apart by the name only.
 * @param cause the raw error
 * @returns the name (when it says something) and the message
 */
function describeCause(cause: unknown): string {
  const message = errorMessage(cause);
  return cause instanceof Error && cause.name !== "Error" ? `${cause.name}: ${message}` : message;
}

/** A write failed but the transport may still be usable (retryable). */
export class TransientWriteError extends Error {
  constructor(cause: unknown) {
    super(`transient serial write failure: ${describeCause(cause)}`, { cause });
    this.name = "TransientWriteError";
  }
}

/** The transport is gone and must be re-established before further writes. */
export class FatalSerialError extends Error {
  constructor(cause: unknown) {
    super(`fatal serial failure: ${describeCause(cause)}`, { cause });
    this.name = "FatalSerialError";
  }
}

/** The port exists but cannot be opened: usually another program holds it. */
export class PortOpenError extends Error {
  constructor(cause: unknown) {
    super(`the port could not be opened: ${describeCause(cause)}`, { cause });
    this.name = "PortOpenError";
  }
}

/** A USB display cannot be opened: on Windows it has no WinUSB driver, on Linux no access, or another program holds it. */
export class UsbOpenError extends Error {
  constructor(cause: unknown) {
    super(`the USB display could not be opened: ${describeCause(cause)}`, { cause });
    this.name = "UsbOpenError";
  }
}

/** The panel does not answer to its greeting: it hangs, or it is another model than the one that was picked. */
export class NoAnswerError extends FatalSerialError {
  /** The start of what the panel sent instead, as hex (`replyExcerpt`); empty when nothing may be shown or nothing came. */
  readonly reply: string;

  /** @param reply the start of what the panel sent */
  constructor(reply = "") {
    super(
      new Error(
        reply === ""
          ? "The display gave no answer to HELLO."
          : `The display gave an unexpected answer to HELLO (${reply}).`,
      ),
    );
    this.name = "NoAnswerError";
    this.reply = reply;
  }
}

/**
 * What makes two failures the same cause in the log of an outage. The bytes of an unexpected answer may differ with
 * every try, so they do not count.
 * @param error why it failed
 * @returns the key
 */
export function causeKey(error: unknown): string {
  // One cause, whether it was asked or is left alone since.
  if (error instanceof UnrecognisedDisplayError) return error.name;
  if (error instanceof RefusedError) return error.name;
  if (!(error instanceof NoAnswerError)) return String(error);
  return `${error.name}: ${error.reply === "" ? "no answer" : "unexpected answer"}`;
}

/** A display the app knows and does not support (too small for its content): trying again is useless. */
export class UnsupportedDisplayError extends Error {
  constructor() {
    super("this model is not supported: its display is too small");
    this.name = "UnsupportedDisplayError";
  }
}

/**
 * A display that did not identify itself as a supported one, although its USB IDs say it could be one. Nothing more is sent
 * to it until the user tries again.
 */
export class UnrecognisedDisplayError extends Error {
  /** @param reply the start of what it sent, as hex; empty when it sent nothing */
  constructor(reply = "") {
    super(
      `the display did not identify itself as a supported one (${reply === "" ? "no answer" : `unexpected answer: ${reply}`})`,
    );
    this.name = "UnrecognisedDisplayError";
  }
}

/** A display answered a command with something other than success. It is there, but it would not do what was asked, so the
 *  connection is tried again like any other failure. */
export class RefusedError extends Error {
  /** @param reply the start of what it sent, as an excerpt; empty when nothing may be shown */
  constructor(reply = "") {
    super(`the display refused a command (${reply === "" ? "without saying why" : `answer: ${reply}`})`);
    this.name = "RefusedError";
  }
}

/** The kinds of a failed connect. */
export const CONNECT_FAILURES = [
  "portUnavailable",
  "usbUnavailable",
  "notResponding",
  "unsupported",
  "unrecognised",
  "other",
] as const;

/** What the user is told about a failed connect. */
export type ConnectFailure = (typeof CONNECT_FAILURES)[number];

/**
 * Sort a failed connect by what the user can do about it. While connecting, a FatalSerialError is a step that did not
 * finish in time or a panel that did not come back after its reset.
 * @param error why the attempt failed
 * @returns the kind of the failure
 */
export function connectFailureOf(error: unknown): ConnectFailure {
  if (error instanceof PortOpenError) return "portUnavailable";
  if (error instanceof UsbOpenError) return "usbUnavailable";
  if (error instanceof UnsupportedDisplayError) return "unsupported";
  if (error instanceof UnrecognisedDisplayError) return "unrecognised";
  if (error instanceof NoAnswerError || error instanceof RefusedError) return "notResponding";
  return error instanceof FatalSerialError ? "notResponding" : "other";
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
