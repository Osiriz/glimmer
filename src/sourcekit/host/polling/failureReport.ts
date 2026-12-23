/** What the log and a card may learn from a failed request. */

import { networkCause } from "../../../core/http";
import { describeFailure, SourceApiError } from "./sourceApiError";

/** Codes of Chromium and Node for a certificate that is not trusted, not valid (yet) or made for another name. */
const CERTIFICATE_CODE =
  /^(?:ERR_CERT_[A-Z_]+|ERR_TLS_CERT_ALTNAME_INVALID|CERT_[A-Z_]+|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_GET_ISSUER_CERT(?:_LOCALLY)?|UNABLE_TO_VERIFY_LEAF_SIGNATURE)$/;

/**
 * A failure outside a poll loop (a form's question, the Discord connection) in a few words for the log.
 * @param error what was thrown
 * @returns kind, status and cause code; anything but an API error is `internal` with its type, never its message
 */
export function failureReport(error: unknown): string {
  if (error instanceof SourceApiError) return describeFailure(error.kind, error.status, error.causeCode);
  return describeFailure("internal", 0, networkCause(error));
}

/**
 * Whether a request failed because the certificate of the server is not accepted.
 * @param error what was thrown
 * @returns true for a certificate problem
 */
export function isCertificateFailure(error: unknown): boolean {
  return (
    error instanceof SourceApiError && error.causeCode !== null && CERTIFICATE_CODE.test(error.causeCode)
  );
}
