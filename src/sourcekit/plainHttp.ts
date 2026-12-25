/**
 * Whether a login travels unencrypted: the sources that send a secret to a server of the user
 * (Unraid key, Pi-hole password, AdGuard Home and LibreHardwareMonitor login) warn about it in their form. Free of
 * Electron/DOM access so the rule is unit-tested in Node.
 */

import { isLoopbackHost } from "./serverUrl";

/**
 * Whether a secret sent to this server crosses the network in clear text: plain `http:` to
 * anything but this PC.
 * @param origin the normalized server origin (`http://host[:port]`), null when the address is unusable
 * @returns true for plain http to another host; false for https, this PC, null and anything unparsable
 */
export function isPlainHttpToOtherHost(origin: string | null): boolean {
  if (origin === null) return false;
  try {
    const { protocol, hostname } = new URL(origin);
    return protocol === "http:" && !isLoopbackHost(hostname);
  } catch {
    return false;
  }
}
