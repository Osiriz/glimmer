/**
 * The address of the API and its login: what is stored (encrypted, as one record) and what a request sends.
 *
 * The address belongs to the secret because it often carries a key itself. Both are saved together, so a login can never
 * go to an address it was not entered for.
 */

import * as z from "zod";
import { isLinkLocalHostname, isLoopbackHostname } from "../../../core/hostAddress";
import { BasicPasswordSchema, BasicUserSchema } from "../../../sourcekit/basicLogin";
import { basicAuthHeader } from "../../../sourcekit/host/basicAuth";

/** Longest address. */
export const CUSTOMAPI_ADDRESS_MAX_LENGTH = 2048;
/** Longest token (a signed token with some claims has about a thousand characters). */
export const CUSTOMAPI_TOKEN_MAX_LENGTH = 4096;

/** Headers the request sets itself or that change how it is sent, and the ones only a browser may set. */
const RESERVED_HEADER =
  /^(?:accept|accept-encoding|connection|content-length|content-type|expect|host|keep-alive|te|trailer|transfer-encoding|upgrade|user-agent|(?:proxy|sec)-.*)$/i;

/** How the API is asked who we are. */
export const LoginSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("none") }),
  z.object({ type: z.literal("basic"), user: BasicUserSchema, password: BasicPasswordSchema }),
  z.object({
    type: z.literal("header"),
    /** For example `X-API-Key` or `Authorization`. */
    name: z
      .string()
      .max(64)
      .regex(/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/)
      .refine((name) => !RESERVED_HEADER.test(name)),
    /** Sent as it is, so `Bearer ` belongs to it. */
    value: z
      .string()
      .max(CUSTOMAPI_TOKEN_MAX_LENGTH)
      .regex(/^[\x21-\x7e](?:[\x20-\x7e]*[\x21-\x7e])?$/),
  }),
]);
export type Login = z.infer<typeof LoginSchema>;

/** What a request needs. */
export interface Connection {
  /** The normalized address. */
  readonly address: string;
  readonly login: Login;
}

/** Why an address cannot be used: it is no web address, or it points to where the source may not ask. */
export type AddressProblem = "invalid" | "refused";

/**
 * Check an address the user typed. Only the address is looked at: a name that resolves to a refused one is not caught.
 * @param input the address; `http://` is assumed without a scheme
 * @param allowLoopback whether this machine itself may be asked: yes on the user's own PC, no on a server whose page
 *   others can open
 * @returns the normalized address without its fragment, or the problem
 */
export function parseApiAddress(
  input: string,
  allowLoopback: boolean,
): { readonly address: string } | { readonly problem: AddressProblem } {
  const text = input.trim();
  if (text === "" || text.length > CUSTOMAPI_ADDRESS_MAX_LENGTH || /[\s\\]/.test(text))
    return { problem: "invalid" };
  // "http:/host" is a typo, not a host without a scheme.
  const withScheme = /^[a-z][a-z0-9+.-]*:\//i.test(text) ? text : `http://${text}`;
  if (!/^https?:\/\/[^/]/i.test(withScheme) || !URL.canParse(withScheme)) return { problem: "invalid" };
  const url = new URL(withScheme);
  // They would be sent as a login without being entered as one.
  if (url.username !== "" || url.password !== "") return { problem: "invalid" };
  if (isLinkLocalHostname(url.hostname) || (!allowLoopback && isLoopbackHostname(url.hostname))) {
    return { problem: "refused" };
  }
  url.hash = "";
  return url.href.length > CUSTOMAPI_ADDRESS_MAX_LENGTH ? { problem: "invalid" } : { address: url.href };
}

/** The form of the stored text; {@link readConnection} checks what is in it. */
export const CONNECTION_PATTERN = /^\{"address":"https?:\/\/.{1,16000}\}$/;

const ConnectionSchema = z.object({ address: z.string(), login: LoginSchema });

/**
 * The text that is stored.
 * @param connection the address and the login
 * @returns the text, matching {@link CONNECTION_PATTERN}
 */
export function connectionText(connection: Connection): string {
  return JSON.stringify({ address: connection.address, login: connection.login });
}

/**
 * Read the stored text.
 * @param text the text
 * @param allowLoopback whether this machine itself may be asked
 * @returns the address and the login, null when it is damaged or may not be used here
 */
export function readConnection(text: string, allowLoopback: boolean): Connection | null {
  let stored: unknown;
  try {
    stored = JSON.parse(text);
  } catch {
    return null;
  }
  const { success, data } = ConnectionSchema.safeParse(stored);
  if (!success) return null;
  const checked = parseApiAddress(data.address, allowLoopback);
  return "address" in checked ? { address: checked.address, login: data.login } : null;
}

/**
 * The headers of a login.
 * @param login the login
 * @returns the headers
 */
export function loginHeaders(login: Login): Readonly<Record<string, string>> {
  if (login.type === "none") return {};
  if (login.type === "header") return { [login.name]: login.value };
  return { Authorization: basicAuthHeader(`${login.user}:${login.password}`) };
}
