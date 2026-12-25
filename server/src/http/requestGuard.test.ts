import { describe, expect, it } from "vitest";
import { RequestGuard } from "./requestGuard";
import type { GuardConfig, GuardHeaders } from "./requestGuard";

/**
 * A guard.
 * @param config what differs from the defaults
 * @returns the guard
 */
function guard(config: Partial<GuardConfig> = {}): RequestGuard {
  return new RequestGuard({ allowedHosts: [], trustProxy: false, ...config });
}

const JSON_POST: GuardHeaders = { host: "tower:8080", "content-type": "application/json" };

describe("RequestGuard.checkHost", () => {
  it.each([
    "localhost",
    "localhost:8080",
    "LOCALHOST:8080",
    "127.0.0.1:8080",
    "192.168.1.20",
    "[::1]:8080",
    "[fe80::1]",
  ])("accepts %s", (host) => {
    expect(guard().checkHost({ host })).toEqual({ ok: true });
  });

  it.each([
    "evil.example",
    "evil.example:8080",
    "tower.local",
    "",
    "999.1.1.1",
    "1.2.3",
    "[not-an-address]",
    "[::1",
  ])("refuses the name %j", (host) => {
    expect(guard().checkHost({ host })).toEqual({ ok: false, status: 403, reason: "host" });
  });

  it("refuses a request without a Host header", () => {
    expect(guard().checkHost({})).toMatchObject({ ok: false, reason: "host" });
  });

  it("accepts the names of ALLOWED_HOSTS with or without the port", () => {
    const allowed = guard({ allowedHosts: ["tower.local", "glimmer.example.org:8443"] });
    expect(allowed.checkHost({ host: "tower.local:8080" })).toEqual({ ok: true });
    expect(allowed.checkHost({ host: "TOWER.local" })).toEqual({ ok: true });
    expect(allowed.checkHost({ host: "glimmer.example.org:8443" })).toEqual({ ok: true });
    expect(allowed.checkHost({ host: "other.local" })).toMatchObject({ ok: false });
  });

  it("accepts the host of PUBLIC_URL", () => {
    const proxied = guard({ publicUrl: "https://Glimmer.example.org" });
    expect(proxied.checkHost({ host: "glimmer.example.org" })).toEqual({ ok: true });
    expect(proxied.checkHost({ host: "glimmer.example.org:81" })).toMatchObject({ ok: false });
  });

  it("takes the first of a header that arrived as a list, and nothing from an empty one", () => {
    expect(guard().checkHost({ host: ["localhost:8080", "evil.example"] })).toEqual({ ok: true });
    expect(guard().checkHost({ host: [] })).toMatchObject({ ok: false });
  });

  it("cuts blanks off the first value of a list header", () => {
    expect(guard().checkHost({ host: "localhost , evil.example" })).toEqual({ ok: true });
    expect(guard().checkHost({ host: "  localhost  " })).toEqual({ ok: true });
  });

  it("refuses an empty host even when ALLOWED_HOSTS holds an empty entry", () => {
    const odd = guard({ allowedHosts: [""] });
    expect(odd.checkHost({})).toMatchObject({ ok: false, reason: "host" });
    expect(odd.checkHost({ host: ":8080" })).toMatchObject({ ok: false, reason: "host" });
  });

  it("reads X-Forwarded-Host only when the proxy is trusted", () => {
    const headers = { host: "127.0.0.1:8080", "x-forwarded-host": "glimmer.example.org, other" };
    expect(guard({ allowedHosts: ["glimmer.example.org"] }).checkHost(headers)).toEqual({ ok: true });
    expect(guard({ trustProxy: true }).checkHost(headers)).toMatchObject({ ok: false });
    expect(guard({ allowedHosts: ["glimmer.example.org"], trustProxy: true }).checkHost(headers)).toEqual({
      ok: true,
    });
    // A trusted proxy that sends none: the Host header counts.
    expect(guard({ trustProxy: true }).checkHost({ host: "127.0.0.1" })).toEqual({ ok: true });
  });

  it("refuses an unknown Host header even when a trusted proxy header names a known host (DNS rebinding)", () => {
    const headers = { host: "evil.example", "x-forwarded-host": "localhost" };
    expect(guard({ trustProxy: true }).checkHost(headers)).toMatchObject({ ok: false, reason: "host" });
    const service = { host: "glimmer:8080", "x-forwarded-host": "glimmer.example.org" };
    const allowedHosts = ["glimmer.example.org", "glimmer"];
    expect(guard({ trustProxy: true, allowedHosts }).checkHost(service)).toEqual({ ok: true });
  });

  it("does not let a forwarded name through when the Host header alone would be refused and the proxy is not trusted", () => {
    expect(guard().checkHost({ host: "evil.example", "x-forwarded-host": "localhost" })).toMatchObject({
      ok: false,
    });
  });
});

describe("RequestGuard.checkChange", () => {
  it("accepts a JSON request without Origin (a tool such as curl)", () => {
    expect(guard().checkChange(JSON_POST)).toEqual({ ok: true });
  });

  it("accepts a JSON request with a charset and the page's own origin", () => {
    expect(
      guard().checkChange({
        ...JSON_POST,
        "content-type": "Application/JSON; charset=utf-8",
        origin: "http://tower:8080",
        "sec-fetch-site": "same-origin",
      }),
    ).toEqual({ ok: true });
  });

  it("accepts blanks before the semicolon of the content type", () => {
    expect(guard().checkChange({ ...JSON_POST, "content-type": "application/json ; charset=utf-8" })).toEqual(
      {
        ok: true,
      },
    );
  });

  it("accepts a request typed into the address bar or sent by a script (Sec-Fetch-Site none)", () => {
    expect(guard().checkChange({ ...JSON_POST, "sec-fetch-site": "none" })).toEqual({ ok: true });
  });

  it.each([
    undefined,
    "text/plain",
    "application/x-www-form-urlencoded",
    "multipart/form-data",
    "application/jsonp",
  ])("refuses the content type %j", (type) => {
    expect(guard().checkChange({ host: "tower", "content-type": type })).toEqual({
      ok: false,
      status: 415,
      reason: "contentType",
    });
  });

  it.each(["cross-site", "same-site"])("refuses Sec-Fetch-Site %s", (site) => {
    expect(guard().checkChange({ ...JSON_POST, "sec-fetch-site": site })).toEqual({
      ok: false,
      status: 403,
      reason: "fetchSite",
    });
  });

  it.each(["http://evil.example", "null", "https://tower:8080", "http://tower:9090"])(
    "refuses the foreign Origin %s",
    (origin) => {
      expect(guard().checkChange({ ...JSON_POST, origin })).toEqual({
        ok: false,
        status: 403,
        reason: "origin",
      });
    },
  );

  it("accepts the origin of PUBLIC_URL, and an https origin with a trusted proxy", () => {
    const proxied = guard({ publicUrl: "https://glimmer.example.org", trustProxy: true });
    expect(
      proxied.checkChange({
        host: "glimmer:8080",
        "content-type": "application/json",
        origin: "https://glimmer.example.org",
      }),
    ).toEqual({ ok: true });
    expect(
      guard({ trustProxy: true }).checkChange({
        host: "glimmer:8080",
        "x-forwarded-host": "tower",
        "x-forwarded-proto": "https",
        "content-type": "application/json",
        origin: "https://tower",
      }),
    ).toEqual({ ok: true });
  });

  it("treats the forwarded protocol as http unless the proxy is trusted and says https", () => {
    expect(guard().ownOrigin({ host: "Tower:8080", "x-forwarded-proto": "https" })).toBe("http://tower:8080");
    expect(guard({ trustProxy: true }).ownOrigin({ host: "tower", "x-forwarded-proto": "http" })).toBe(
      "http://tower",
    );
  });
});

describe("isSecure", () => {
  it("goes by the origin the browser names, not by the proxy", () => {
    expect(guard().isSecure({ origin: "HTTPS://tower" })).toBe(true);
    expect(guard().isSecure({ origin: "http://tower", "x-forwarded-proto": "https" })).toBe(false);
    expect(guard().isSecure({})).toBe(false);
  });
});

describe("checkFetchSite", () => {
  it.each(["", "same-origin", "none"])("lets %j through", (site) => {
    expect(guard().checkFetchSite(site === "" ? {} : { "sec-fetch-site": site })).toEqual({ ok: true });
  });

  it("lets an empty list of values through like a missing header", () => {
    expect(guard().checkFetchSite({ "sec-fetch-site": [] })).toEqual({ ok: true });
  });

  it.each(["cross-site", "same-site"])("refuses %s", (site) => {
    expect(guard().checkFetchSite({ "sec-fetch-site": site })).toEqual({
      ok: false,
      status: 403,
      reason: "fetchSite",
    });
  });
});
