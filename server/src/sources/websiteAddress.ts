/**
 * Which addresses the website mode refuses: the server itself. A page that is asked for
 * `http://127.0.0.1:8080/` would show the server's own pages (and, with the host-network option, every service on the
 * host's loopback) on the display and in the preview; `169.254.0.0/16` holds the metadata services of cloud hosts.
 * Addresses in the LAN stay allowed: a dashboard of the home server is what the website mode is for.
 *
 * The check looks at the address only. A name that resolves to a refused address (DNS rebinding) is not caught; the docs
 * say so. Neither is an image or a script of an allowed page that a redirect sends to a refused address before the page
 * is captured the first time: such a page is not captured at all (`isBlockedPageAddress`), but what it loaded meanwhile
 * was loaded.
 */

import { validateWebsiteUrl } from "../../../src/core/security";

/**
 * The four octets of an IPv4 address in dotted form.
 * @param host the host of a URL
 * @returns the octets, or null when it is no dotted IPv4 address
 */
function ipv4Octets(host: string): number[] | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  return match ? match.slice(1).map(Number) : null;
}

/**
 * The IPv4 address inside an IPv4-mapped IPv6 address (`::ffff:7f00:1`, which is how a URL spells `::ffff:127.0.0.1`).
 * @param host the host of a URL, without brackets
 * @returns the dotted IPv4 form, or null when it is no mapped address
 */
function mappedIpv4(host: string): string | null {
  const match = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
  if (!match) return null;
  const high = Number.parseInt(match[1] as string, 16);
  const low = Number.parseInt(match[2] as string, 16);
  return `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
}

/**
 * Whether a host is the server itself or a link-local address.
 * @param hostname the host of a URL (an IPv6 address in brackets)
 * @returns true when the website mode refuses it
 */
export function isBlockedWebsiteHost(hostname: string): boolean {
  // A trailing dot marks a full name and leads to the same host (`localhost.`).
  const host = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.+$/, "");
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host === "::" || host === "::1") return true;
  // IPv6 link-local (fe80::/10) and the metadata address of AWS (fd00:ec2::254).
  if (/^fe[89ab][0-9a-f]:/.test(host) || host === "fd00:ec2::254") return true;
  const octets = ipv4Octets(mappedIpv4(host) ?? host);
  if (!octets) return false;
  const [first, second] = octets as [number, number, number, number];
  return first === 127 || first === 0 || (first === 169 && second === 254);
}

/**
 * Whether the browser of the website mode may make a request: http or https, and not to the server itself. Asked for
 * every request the page starts. Playwright asks only for the first address of a redirect, and never for a WebSocket,
 * so a redirect or a script can still reach a refused address: {@link isBlockedPageAddress} catches what got through.
 * @param url the address of the request
 * @returns true when it may go out
 */
export function isAllowedWebsiteRequest(url: string): boolean {
  if (!URL.canParse(url)) return false;
  const { protocol, hostname } = new URL(url);
  return (protocol === "http:" || protocol === "https:") && !isBlockedWebsiteHost(hostname);
}

/** The schemes {@link isBlockedPageAddress} looks at: the ones that reach a host over the network. */
const NETWORK_PROTOCOLS = new Set(["http:", "https:", "ws:", "wss:"]);

/**
 * Whether an address a page reached (a frame, a step of a redirect, a WebSocket) is one the website mode refuses. A
 * page that reached one is not captured, so the server's own pages never get onto the display or into the preview by a
 * detour. Addresses without a host (`about:blank`, `data:`) are not refused here.
 * @param url the address
 * @returns true for http(s) or ws(s) to the server itself or a link-local address
 */
export function isBlockedPageAddress(url: string): boolean {
  if (!URL.canParse(url)) return false;
  const { protocol, hostname } = new URL(url);
  return NETWORK_PROTOCOLS.has(protocol) && isBlockedWebsiteHost(hostname);
}

/**
 * Check the address of the website mode: http or https, no credentials, and not the server itself.
 * @param value the address from the settings
 * @returns the normalized address
 * @throws Error when it cannot be shown
 */
export function checkWebsiteAddress(value: string): string {
  const url = validateWebsiteUrl(value);
  if (isBlockedWebsiteHost(new URL(url).hostname)) {
    throw new Error("This address points to the server itself and is not allowed.");
  }
  return url;
}
