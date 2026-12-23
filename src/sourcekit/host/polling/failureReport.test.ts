import { describe, expect, it } from "vitest";
import { failureReport, isCertificateFailure } from "./failureReport";
import { SourceApiError } from "./sourceApiError";

const failed = (causeCode: string | null) => new SourceApiError("Test request", "network", 0, causeCode);

describe("failureReport", () => {
  it("names kind, status and cause code of an API error", () => {
    expect(failureReport(failed("ECONNREFUSED"))).toBe("network ECONNREFUSED");
    expect(failureReport(new SourceApiError("Test request", "server", 503))).toBe("server 503");
  });

  it("calls everything else internal and names its type, never its message", () => {
    expect(failureReport(new TypeError("cannot read http://secret.example"))).toBe("internal TypeError");
    expect(failureReport("secret text")).toBe("internal");
  });
});

describe("isCertificateFailure", () => {
  it.each([
    "ERR_CERT_AUTHORITY_INVALID",
    "ERR_CERT_COMMON_NAME_INVALID",
    "ERR_TLS_CERT_ALTNAME_INVALID",
    "CERT_HAS_EXPIRED",
    "DEPTH_ZERO_SELF_SIGNED_CERT",
    "SELF_SIGNED_CERT_IN_CHAIN",
    "UNABLE_TO_GET_ISSUER_CERT",
    "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
    "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  ])("recognizes %s", (code) => {
    expect(isCertificateFailure(failed(code))).toBe(true);
  });

  it.each([
    "ECONNREFUSED",
    "TIMEOUT",
    "ERR_SSL_PROTOCOL_ERROR",
    "XERR_CERT_INVALID",
    "CERT_HAS_EXPIRED!",
    null,
  ])("does not take %s for one", (code) => {
    expect(isCertificateFailure(failed(code))).toBe(false);
  });

  it("does not take another error for one", () => {
    expect(isCertificateFailure(Object.assign(new Error("x"), { causeCode: "CERT_HAS_EXPIRED" }))).toBe(
      false,
    );
  });
});
