/**
 * The address of the API and its login: what the user types and what is stored (encrypted, as one record).
 *
 * The address belongs to the secret because it often carries a key itself. Both are saved together, so a login can never
 * go to an address it was not entered for.
 */

import * as z from "zod";
import { isLinkLocalHostname, isLoopbackHostname } from "../../sourcekit/hostAddress";
import { BasicPasswordSchema, BasicUserSchema } from "../../sourcekit/basicLogin";

/** Longest address. */
export const CUSTOMAPI_ADDRESS_MAX_LENGTH = 2048;
/** Longest token (a signed token with some claims has about a thousand characters). */
export const CUSTOMAPI_TOKEN_MAX_LENGTH = 4096;

/** Headers the request sets itself or that change how it is sent, and the ones only a browser may set. */
const RESERVED_HEADER =
  /^(?:accept|accept-encoding|connection|content-length|content-type|expect|host|keep-alive|te|trailer|transfer-encoding|upgrade|user-agent|(?:proxy|sec)-.*)$/i;

/** A token as it is sent: printable characters of ASCII, without a space at its ends. */
const TokenSchema = z
  .string()
  .max(CUSTOMAPI_TOKEN_MAX_LENGTH)
  .regex(/^[\x21-\x7e](?:[\x20-\x7e]*[\x21-\x7e])?$/);

/** The name of a header the user may set. */
const HeaderNameSchema = z
  .string()
  .max(64)
  .regex(/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/)
  .refine((name) => !RESERVED_HEADER.test(name));

/** How the API is asked who we are. */
export const LoginSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("none") }),
  z.object({ type: z.literal("basic"), user: BasicUserSchema, password: BasicPasswordSchema }),
  z.object({
    type: z.literal("header"),
    /** For example `X-API-Key` or `Authorization`. */
    name: HeaderNameSchema,
    /** Sent as it is, so `Bearer ` belongs to it. */
    value: TokenSchema,
  }),
  /** The token stands in the address, where that says `{token}`. */
  z.object({ type: z.literal("address"), value: TokenSchema }),
]);
export type Login = z.infer<typeof LoginSchema>;

/** The kind of a login, which says nothing about who logs in. */
export const LoginKindSchema = z.discriminatedUnion("type", [
  z.object({ type: z.enum(["none", "basic", "address"]) }),
  z.object({ type: z.literal("header"), name: HeaderNameSchema }),
]);
export type LoginKind = z.infer<typeof LoginKindSchema>;

/**
 * The kind of a login.
 * @param login the login
 * @returns its type and the name of its header, never a value
 */
export function loginKind(login: Login): LoginKind {
  return login.type === "header" ? { type: "header", name: login.name } : { type: login.type };
}

/** What a request needs. */
export interface Connection {
  /** The normalized address; with a token in it, `{token}` stands for that. */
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
  // "http//host" and "http:/host" are typos, not hosts without a scheme.
  if (/^https?[;.]?\/\//i.test(text)) return { problem: "invalid" };
  const withScheme = /^[a-z][a-z0-9+.-]*:\//i.test(text) ? text : `http://${text}`;
  if (!/^https?:\/\/[^/]/i.test(withScheme) || !URL.canParse(withScheme)) return { problem: "invalid" };
  const url = new URL(withScheme);
  // They would be sent as a login without being entered as one.
  if (url.username !== "" || url.password !== "") return { problem: "invalid" };
  if (isLinkLocalHostname(url.hostname) || (!allowLoopback && isLoopbackHostname(url.hostname))) {
    return { problem: "refused" };
  }
  // "192.168.1" is read as 192.168.0.1: another device than the one that was meant.
  const host = /^https?:\/\/([\d.]+)(?=[:/?#]|$)/i.exec(withScheme)?.[1];
  if (host !== undefined && host !== url.hostname) return { problem: "invalid" };
  url.hash = "";
  return url.href.length > CUSTOMAPI_ADDRESS_MAX_LENGTH ? { problem: "invalid" } : { address: url.href };
}

/** Where the token belongs in an address. In a path the braces are encoded when the address is normalized. */
export const TOKEN_PLACE = /(?:\{|%7B)token(?:\}|%7D)/gi;

/**
 * Whether an address says where its token belongs.
 * @param address the normalized address
 * @returns true for `{token}` in its path or its query; in the name of the host it would decide who gets the token
 */
export function hasTokenPlace(address: string): boolean {
  const { host, pathname, search } = new URL(address);
  return host.search(TOKEN_PLACE) < 0 && (pathname + search).search(TOKEN_PLACE) >= 0;
}

/**
 * The address a request goes to.
 * @param connection the address and the login
 * @returns the address, with its token when the login is one in the address; other braces stay as they are
 */
export function requestAddress(connection: Connection): string {
  const { address, login } = connection;
  if (login.type !== "address") return address;
  const { origin, pathname, search } = new URL(address);
  // A colon needs no encoding, and some services want it as it is ("/bot123:abc/").
  const token = encodeURIComponent(login.value).replaceAll("%3A", ":");
  return origin + (pathname + search).replace(TOKEN_PLACE, () => token);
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

/** Why a stored text cannot be used: it is no valid record, or its address may not be asked from here. */
export type ConnectionProblem = "damaged" | "refused";

/**
 * Read the stored text.
 * @param text the text
 * @param allowLoopback whether this machine itself may be asked
 * @returns the address and the login, or why they cannot be used
 */
export function readConnection(text: string, allowLoopback: boolean): Connection | ConnectionProblem {
  let stored: unknown;
  try {
    stored = JSON.parse(text);
  } catch {
    return "damaged";
  }
  const { success, data } = ConnectionSchema.safeParse(stored);
  if (!success) return "damaged";
  const checked = parseApiAddress(data.address, allowLoopback);
  if ("address" in checked) {
    const { address } = checked;
    if (data.login.type === "address" && !hasTokenPlace(address)) return "damaged";
    return { address, login: data.login };
  }
  return checked.problem === "refused" ? "refused" : "damaged";
}
