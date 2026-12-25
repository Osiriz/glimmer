/** The header of an HTTP Basic Auth login, for the clients that send one. */

/**
 * The value of a Basic Auth header.
 * @param login the stored login, `user:password`
 * @returns "Basic <base64 of the UTF-8 bytes>"
 */
export function basicAuthHeader(login: string): string {
  return `Basic ${Buffer.from(login, "utf8").toString("base64")}`;
}
