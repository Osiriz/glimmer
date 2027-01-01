/**
 * The address as it goes into a file. A key in an address cannot be recognized for sure, so everything that can be one is
 * replaced by a placeholder until the user shows it: every value of the query, parts of the path that look like a key,
 * and a host in a home network.
 */

import { findToken, looksLikeKey } from "./addressToken";
import { parseApiAddress, TOKEN_PLACE } from "./connection";

/** A part of an address that can be hidden. */
export interface AddressPart {
  /** What it is, which also names its placeholder. */
  readonly name: string;
  readonly text: string;
  /** Where it is in the address. */
  readonly start: number;
  /** Whether it is hidden unless the user shows it. */
  readonly isPrivate: boolean;
}

/** An address and its parts, in order. */
export interface DividedAddress {
  readonly address: string;
  readonly parts: readonly AddressPart[];
}

/** An address with placeholders. */
export interface FileAddress {
  readonly address: string;
  /** The names of the placeholders; other braces belong to the address. */
  readonly placeholders: readonly string[];
}

/** Endings of names that lead to somebody's home from outside. */
const HOME_SERVICE =
  "(?:duckdns|dyndns|dynu|no-ip|hopto|zapto|sytes|ddns|dynv6|myfritz|synology|myds|selfhost)\\.(?:org|net|com|me|biz|eu|de)";
/** Names that only a home network knows, and those that lead to one. */
const HOME_NAME = new RegExp(
  `^[^.]+$|\\.(?:local|localdomain|lan|home|internal|intranet|arpa|corp|box|${HOME_SERVICE})$`,
);
const TOKEN = "{token}";

/**
 * Whether a part could be a key or say who somebody is. It is better to hide too much: the user can show it.
 * @param text the part
 * @returns true for long numbers, mixed texts and mail addresses
 */
function mayBePrivate(text: string): boolean {
  return (
    looksLikeKey(text) ||
    /^\d{8,}$/.test(text) ||
    /@|%40/.test(text) ||
    (text.length >= 16 && /\d/.test(text) && /[a-z]/i.test(text)) ||
    (text.length >= 20 && /[a-z]/.test(text) && /[A-Z]/.test(text))
  );
}

/**
 * Whether a host is in a home network or says whose it is.
 * @param hostname the host of a URL
 * @returns true for every IP address, too
 */
function isPrivateHost(hostname: string): boolean {
  return /^\[|^[\d.]+$/.test(hostname) || HOME_NAME.test(hostname) || hostname.split(".").some(mayBePrivate);
}

/**
 * Divide an address into the parts that can be hidden.
 * @param typed the address as it was typed
 * @param hasToken whether the login is a token in the address: a key in it is that token, which never stays
 * @returns the address and its parts, null when it is no web address
 */
export function divideAddress(typed: string, hasToken: boolean): DividedAddress | null {
  const checked = parseApiAddress((hasToken ? findToken(typed)?.address : undefined) ?? typed, true);
  if ("problem" in checked) return null;
  const address = checked.address.replace(TOKEN_PLACE, TOKEN);
  const { hostname, search } = new URL(checked.address);
  const from = address.indexOf("//") + 2;
  const parts: AddressPart[] = [
    { name: "host", text: hostname, start: from, isPrivate: isPrivateHost(hostname) },
  ];
  const add = (name: string, text: string, start: number, isPrivate: boolean): void => {
    if (text !== "" && !text.includes(TOKEN)) parts.push({ name, text, start, isPrivate });
  };
  const query = search === "" ? address.length : address.indexOf("?");
  const path = address.indexOf("/", from);
  for (const { 0: text, index } of address.slice(path, query).matchAll(/[^/]+/g)) {
    add("part", text, path + index, mayBePrivate(text));
  }
  for (const { 0: pair, index } of address.slice(query + 1).matchAll(/[^&]+/g)) {
    const start = query + 1 + index;
    const equals = pair.indexOf("=");
    // Without a name, or with a key as its name, all of it is the value.
    if (equals < 0 || mayBePrivate(pair.slice(0, equals))) add("value", pair, start, true);
    else add(pair.slice(0, equals), pair.slice(equals + 1), start + equals + 1, true);
  }
  return { address, parts };
}

/**
 * The address with placeholders for its hidden parts.
 * @param divided the address and its parts
 * @param hidden the places of the hidden parts
 * @returns the text that goes into the file
 */
export function fileAddress(divided: DividedAddress, hidden: ReadonlySet<number>): FileAddress {
  const { address, parts } = divided;
  const placeholders: string[] = [];
  const isTaken = (name: string): boolean =>
    name === "token" || placeholders.includes(name) || placesOf(address, [name]).length > 0;
  let text = "";
  let end = 0;
  for (const [at, part] of parts.entries()) {
    if (!hidden.has(at)) continue;
    const base = part.name.replaceAll(/%[\da-f]{2}|[^\w-]/gi, "").slice(0, 30) || "value";
    let name = base;
    for (let count = 2; isTaken(name); count += 1) name = `${base}${count}`;
    placeholders.push(name);
    text += `${address.slice(end, part.start)}{${name}}`;
    end = part.start + part.text.length;
  }
  return { address: text + address.slice(end), placeholders };
}

/**
 * The placeholders that are still in an address.
 * @param address the address, typed or normalized
 * @param names the names of the placeholders
 * @returns the names that are in it
 */
export function placesOf(address: string, names: readonly string[]): string[] {
  const text = address.replaceAll(/%7B/gi, "{").replaceAll(/%7D/gi, "}").toLowerCase();
  return names.filter((name) => text.includes(`{${name.toLowerCase()}}`));
}

/** An address of any kind in a text, without the punctuation behind it. */
const ADDRESSES = /\b[a-z][a-z\d+.-]{0,20}:\/\/[^\s<>"']*[^\s<>"'.,;:!?)\]]/gi;

const BYTE = String.raw`(?:25[0-5]|2[0-4]\d|1?\d?\d)`;
/** What may be private outside of an address, and what stands for it. The first ones have parts of the later ones. */
const PRIVATE_WORDS: readonly (readonly [RegExp, string])[] = [
  // A login in front of a host, without the kind of address.
  [/[^\s<>"'(),;/@:]{1,64}:[^\s<>"'@/]{1,64}@[\w.-]*\w/g, "{login}"],
  [/[^\s<>"'(),;/@:]{1,64}@[\w-]+(?:\.[\w-]+)+/g, "{mail}"],
  [/\b[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\b/gi, "{key}"],
  [/\b[\da-f]{2}(?:([:-])[\da-f]{2})(?:\1[\da-f]{2}){4}\b/gi, "{mac}"],
  [new RegExp(String.raw`(?<![\w.])(?:${BYTE}\.){3}${BYTE}(?!\.?\w)`, "g"), "{ip}"],
  [
    new RegExp(
      String.raw`(?<![\w.-])[\w-]+(?:\.[\w-]+)*\.(?:local|localdomain|lan|internal|intranet|home\.arpa|fritz\.box|${HOME_SERVICE})(?!\.?[\w-])`,
      "gi",
    ),
    "{host}",
  ],
];

/**
 * Whether a run of digits, letters and colons is an IPv6 address and not a time.
 * @param text the run
 * @returns true for one that is written in full or has a gap
 */
const isIpv6 = (text: string): boolean => URL.canParse(`http://[${text}]/`);

/**
 * Hide what may be private in an address.
 * @param address the address
 * @returns the address with placeholders
 */
function publicAddress(address: string): string {
  // None for another kind of address than a web one.
  const divided = divideAddress(address, false);
  if (divided === null) return "{address}";
  const hidden = divided.parts.flatMap(({ isPrivate }, at) => (isPrivate ? [at] : []));
  // What is behind a # is no part of the divided address; it is left out, as it can carry a key.
  if (hidden.length === 0 && !address.includes("#")) return address;
  return fileAddress(divided, new Set(hidden)).address;
}

/**
 * Hide the words of a text that look like a key or lead to somebody.
 * @param text the text
 * @returns the text with placeholders
 */
function publicWords(text: string): string {
  let result = text;
  for (const [words, place] of PRIVATE_WORDS) result = result.replaceAll(words, place);
  result = result.replaceAll(/(?<![\w:])[\da-f:]{3,}(?![\w:])/gi, (word) => (isIpv6(word) ? "{ip}" : word));
  // A signed token is made of parts with a dot between them.
  return result.replaceAll(/[\w.-]+/g, (word) => (word.split(".").some(looksLikeKey) ? "{key}" : word));
}

/**
 * Hide what may be private in a text: in its addresses, and the words that look like a key or lead to somebody.
 * @param text the text
 * @returns the text with placeholders
 */
export function withoutPrivate(text: string): string {
  let end = 0;
  let result = "";
  for (const { 0: address, index } of text.matchAll(ADDRESSES)) {
    result += publicWords(text.slice(end, index)) + publicAddress(address);
    end = index + address.length;
  }
  return result + publicWords(text.slice(end));
}
