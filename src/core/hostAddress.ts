/**
 * What the host of an address points to: this machine itself or a link-local address. The website mode of the server
 * and the sources that ask an address the user typed refuse some of them. Only the address is looked at: a name that
 * resolves to such an address is not caught.
 */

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
 * The host as it is compared: lower case, without brackets and without the trailing dot of a full name (`localhost.`
 * leads to the same host).
 * @param hostname the host of a URL (an IPv6 address in brackets)
 * @returns the host and, for an IPv4 address in any spelling, its octets
 */
function readHost(hostname: string): { host: string; octets: number[] | null } {
  const host = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.+$/, "");
  return { host, octets: ipv4Octets(mappedIpv4(host) ?? host) };
}

/**
 * Whether a host is the machine that asks.
 * @param hostname the host of a URL (an IPv6 address in brackets)
 * @returns true for localhost, 127.0.0.0/8, 0.0.0.0/8, :: and ::1
 */
export function isLoopbackHostname(hostname: string): boolean {
  const { host, octets } = readHost(hostname);
  if (host === "localhost" || host.endsWith(".localhost") || host === "::" || host === "::1") return true;
  return octets !== null && (octets[0] === 127 || octets[0] === 0);
}

/**
 * Whether a host is a link-local address, where cloud hosts keep their metadata service.
 * @param hostname the host of a URL (an IPv6 address in brackets)
 * @returns true for 169.254.0.0/16, fe80::/10 and the metadata address of AWS (fd00:ec2::254)
 */
export function isLinkLocalHostname(hostname: string): boolean {
  const { host, octets } = readHost(hostname);
  if (/^fe[89ab][0-9a-f]:/.test(host) || host === "fd00:ec2::254") return true;
  return octets !== null && octets[0] === 169 && octets[1] === 254;
}
