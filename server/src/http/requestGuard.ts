/**
 * The checks every request passes before it reaches a route, the login (`auth/pageLogin.ts`) included. The page sets API
 * keys, so a web page of a stranger must not be able to drive it from the browser of someone who is logged in:
 *
 * - the `Host` header must be `localhost`, an IP address (DNS rebinding needs a name of the attacker, never an
 *   address), a name of `ALLOWED_HOSTS` or the host of `PUBLIC_URL`;
 * - a request that changes something is a POST with `Content-Type: application/json` (a foreign page cannot send that
 *   without a CORS preflight, and the server sends no CORS headers);
 * - its `Origin`, when the browser sends one, is the page's own origin or `PUBLIC_URL`, and its `Sec-Fetch-Site` is
 *   `same-origin` or `none`. Tools such as curl send neither, and are let through: they are not a browser that an
 *   attacker's page can use.
 * - a read of the API (`/api/state`, `/api/events`, `/api/diagnostics`, `/api/report`) whose `Sec-Fetch-Site` is there must be
 *   `same-origin` or `none` as well: a foreign page can read nothing of it anyway, but it could hold the few places of
 *   the event stream open.
 *
 * Behind a reverse proxy the `X-Forwarded-Host` and `X-Forwarded-Proto` headers count only with `TRUST_PROXY=true`.
 */

import { isIP } from "node:net";

/** What the guard is configured with. */
export interface GuardConfig {
  /** `ALLOWED_HOSTS`: host names (lower case), with or without a port. */
  readonly allowedHosts: readonly string[];
  /** `PUBLIC_URL`: the public origin of the page behind a proxy. */
  readonly publicUrl?: string | undefined;
  /** `TRUST_PROXY`: read the `X-Forwarded-*` headers. */
  readonly trustProxy: boolean;
}

/** The headers the guard reads (lower-case names, as `node:http` gives them). */
export type GuardHeaders = Readonly<Record<string, string | string[] | undefined>>;

/** Why a request is refused. */
export type RefusalReason = "host" | "origin" | "fetchSite" | "contentType";

/** The verdict of a check. */
export type Verdict =
  { readonly ok: true } | { readonly ok: false; readonly status: 403 | 415; readonly reason: RefusalReason };

/**
 * On every answer: no guessing of types, and no other site may embed what the server sends. The second one also holds
 * over plain HTTP, where browsers leave out the `Sec-Fetch-Site` header.
 */
export const PROTECTION_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
} as const;

const ALLOWED: Verdict = { ok: true };

/**
 * The first value of a header (a proxy may list several, the first is the client's).
 * @param value the header
 * @returns the first value, trimmed; "" when there is none
 */
function first(value: string | string[] | undefined): string {
  const text = Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
  const comma = text.indexOf(",");
  return (comma === -1 ? text : text.slice(0, comma)).trim();
}

/**
 * The host name of a `Host` header: the port is cut off, an IPv6 literal keeps its brackets.
 * @param host the header, such as `tower.local:8080` or `[::1]:8080`
 * @returns the lower-case name
 */
function hostName(host: string): string {
  const lower = host.toLowerCase();
  if (lower.startsWith("[")) return lower.slice(0, lower.indexOf("]") + 1);
  const colon = lower.indexOf(":");
  return colon === -1 ? lower : lower.slice(0, colon);
}

/**
 * Whether a host name is an IP address (v4, or v6 in brackets).
 * @param name the name from {@link hostName}
 * @returns true for an address
 */
function isAddress(name: string): boolean {
  return name.startsWith("[") ? isIP(name.slice(1, -1)) === 6 : isIP(name) === 4;
}

/** The guard. */
export class RequestGuard {
  private readonly config: GuardConfig;
  private readonly publicHost: string | null;

  /** @param config the allowed host names, the public address and the proxy trust */
  constructor(config: GuardConfig) {
    this.config = config;
    this.publicHost = config.publicUrl === undefined ? null : new URL(config.publicUrl).host.toLowerCase();
  }

  /**
   * The host the client used: the proxy's report when it is trusted, else the `Host` header.
   * @param headers the request headers
   * @returns the host with its port, "" when there is none
   */
  private host(headers: GuardHeaders): string {
    const forwarded = this.config.trustProxy ? first(headers["x-forwarded-host"]) : "";
    return forwarded !== "" ? forwarded : first(headers.host);
  }

  /**
   * Check the `Host` header, and with a trusted proxy the forwarded host too. The `Host` counts in any case: a page
   * that reaches the server by DNS rebinding can add a forwarded header, but it cannot choose its `Host`.
   * @param headers the request headers
   * @returns the verdict
   */
  checkHost(headers: GuardHeaders): Verdict {
    return this.isKnown(first(headers.host)) && this.isKnown(this.host(headers))
      ? ALLOWED
      : { ok: false, status: 403, reason: "host" };
  }

  /**
   * Whether the server answers to a host.
   * @param value the host, with or without a port
   * @returns true for localhost, an IP address, the public address and the allowed names
   */
  private isKnown(value: string): boolean {
    const host = value.toLowerCase();
    const name = hostName(host);
    return (
      name !== "" &&
      (name === "localhost" ||
        isAddress(name) ||
        host === this.publicHost ||
        this.config.allowedHosts.includes(name) ||
        this.config.allowedHosts.includes(host))
    );
  }

  /**
   * The origin of the page as the client sees it.
   * @param headers the request headers
   * @returns for example `http://tower:8080`
   */
  ownOrigin(headers: GuardHeaders): string {
    const proto =
      this.config.trustProxy && first(headers["x-forwarded-proto"]) === "https" ? "https" : "http";
    return `${proto}://${this.host(headers).toLowerCase()}`;
  }

  /**
   * Whether the browser opened the page over HTTPS, as the `Origin` of its request says (checked by
   * {@link checkChange}).
   * @param headers the request headers
   * @returns true for an origin with HTTPS
   */
  isSecure(headers: GuardHeaders): boolean {
    return first(headers.origin).toLowerCase().startsWith("https://");
  }

  /**
   * Check a request that changes something (the host is checked on its own).
   * @param headers the request headers
   * @returns the verdict
   */
  checkChange(headers: GuardHeaders): Verdict {
    const type = first(headers["content-type"]).split(";")[0]?.trim().toLowerCase();
    if (type !== "application/json") return { ok: false, status: 415, reason: "contentType" };
    const site = this.checkFetchSite(headers);
    if (!site.ok) return site;
    const origin = first(headers.origin).toLowerCase();
    if (origin !== "" && origin !== this.ownOrigin(headers) && origin !== this.config.publicUrl) {
      return { ok: false, status: 403, reason: "origin" };
    }
    return ALLOWED;
  }

  /**
   * Check `Sec-Fetch-Site`: a browser that sends it must name the page itself or a typed address. A request without it
   * (curl, an old browser) passes.
   * @param headers the request headers
   * @returns the verdict
   */
  checkFetchSite(headers: GuardHeaders): Verdict {
    const site = first(headers["sec-fetch-site"]);
    return site === "" || site === "same-origin" || site === "none"
      ? ALLOWED
      : { ok: false, status: 403, reason: "fetchSite" };
  }
}

/** The text of the page a refused host gets: it names the setting that fixes it. */
export const HOST_REFUSED_TEXT =
  "This name is not allowed to reach Glimmer. Open the page by IP address, or add the name to the setting ALLOWED_HOSTS " +
  "(or set PUBLIC_URL when a reverse proxy serves it) and restart the container.\n";
