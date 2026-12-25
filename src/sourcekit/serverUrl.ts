/**
 * The rules for the address of a server the user types (Unraid, Pi-hole, AdGuard Home, LibreHardwareMonitor). Free of Electron/DOM
 * access.
 */

/** Upper bound for the server URL typed by the user. */
export const SERVER_URL_MAX_LENGTH = 2048;

/**
 * Reduce a server address typed by the user to its origin.
 *
 * Only `http:` and `https:` are accepted, credentials in the URL are refused,
 * and path, query and fragment are dropped (a client always appends its fixed
 * paths itself, so a typed path can never redirect a secret elsewhere).
 * The input may omit the scheme (`tower.local`, `192.168.1.10:8080`), `http://` is
 * assumed then. Private and public hosts are treated alike on purpose: the server
 * may also be reachable over a VPN or a reverse proxy.
 * @param input the text from the settings field
 * @returns the origin (`http://host[:port]`), or null when the input is not usable
 */
export function normalizeServerUrl(input: string): string | null {
  const text = input.trim();
  if (text.length === 0 || text.length > SERVER_URL_MAX_LENGTH) return null;
  // "http:/host" (one slash) is a typo, not a scheme-less host: refuse it.
  if (/^[a-z][a-z0-9+.-]*:\/(?!\/)/i.test(text)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username !== "" || url.password !== "") return null;
  return url.origin;
}

/**
 * Whether a host is this PC. A login to any other host over plain http travels
 * unencrypted through the network, so the form warns about it.
 * @param host the host field
 * @returns true for "localhost", 127.x.x.x and ::1
 */
export function isLoopbackHost(host: string): boolean {
  const text = host
    .trim()
    .toLowerCase()
    .replace(/^\[(.*)\]$/, "$1");
  return text === "localhost" || text === "::1" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(text);
}
