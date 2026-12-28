/** Finds a key in a typed address, so that it can go into the field for it. */

import { LoginSchema, parseApiAddress } from "./connection";

/** Names of query parameters that hold a key, without the characters between their words. */
const KEY_NAME =
  /^(?:x?api(?:key|token)|appid|key|token|(?:access|auth|secret)(?:key|token)?|subscriptionkey|clientsecret|passw(?:or)?d|pwd|sig(?:nature)?)$/i;

/** The bot of a messenger: its number and its key, behind the word `bot`. */
const BOT = /^bot(\d+(?::|%3A)[\w-]{30,})$/i;

/**
 * Whether a part of a path looks like a key: long and mixed as no word is.
 * @param part the part
 * @returns true for a key
 */
export const looksLikeKey = (part: string): boolean =>
  /^[\da-f]{32,}$/i.test(part) ||
  (/^[a-z\d]{24,}$/i.test(part) && /[a-z]/i.test(part) && /\d.*\d.*\d/.test(part)) ||
  (/^[\w-]{24,}$/.test(part) && [/[a-z]/, /[A-Z]/, /\d/].every((kind) => kind.test(part)));

/**
 * A token as it is, also when it was copied from an address, where some characters are encoded.
 * @param token the token
 * @returns the token without the encoding; the same one when it has none
 */
export function decodedToken(token: string): string {
  if (!/%[\da-f]{2}/i.test(token) || !/^(?:[\w.~!$&'()*+,;=:@/?-]|%[\da-f]{2})*$/i.test(token)) return token;
  try {
    return decodeURIComponent(token);
  } catch {
    return token;
  }
}

/** An address without its key. */
export interface FoundToken {
  /** The address with `{token}` in its place. */
  readonly address: string;
  readonly value: string;
}

/**
 * Where a key stands in an address: in the query, otherwise in the path.
 * @param address the normalized address
 * @returns its start and end, null without one
 */
function keyPlace(address: string): readonly [number, number] | null {
  const query = address.indexOf("?");
  const end = query < 0 ? address.length : query;
  for (const match of address.slice(end).matchAll(/[?&]([^=&]+)=([^&]+)/g)) {
    const [whole, name = "", value = ""] = match;
    const to = end + match.index + whole.length;
    if (KEY_NAME.test(name.replaceAll(/[-_.]/g, ""))) return [to - value.length, to];
  }
  // Behind "https://": the host is no part of the path.
  const path = address.indexOf("/", address.indexOf("//") + 2);
  for (const match of address.slice(path, end).matchAll(/[^/]+/g)) {
    const [part] = match;
    const to = path + match.index + part.length;
    const key = BOT.exec(part)?.[1] ?? (looksLikeKey(part) ? part : null);
    if (key !== null) return [to - key.length, to];
  }
  return null;
}

/**
 * Look for a key in an address.
 * @param typed the typed address
 * @returns the address without the key, and the key; null when there is none or its place is marked already
 */
export function findToken(typed: string): FoundToken | null {
  const checked = parseApiAddress(typed, true);
  if ("problem" in checked) return null;
  const { address } = checked;
  const place = keyPlace(address);
  if (place === null) return null;
  const value = decodedToken(address.slice(...place));
  if (/^\{token\}$/i.test(value) || !LoginSchema.safeParse({ type: "address", value }).success) return null;
  return { address: `${address.slice(0, place[0])}{token}${address.slice(place[1])}`, value };
}
