/**
 * Masks what must not stand in a public issue in the log of a problem report: paths, addresses, host names, e-mail
 * addresses and serial numbers. It errs on the side of masking. It runs when the report is built, so lines that an older
 * version wrote are covered too.
 */

import { BY_SERIAL_NUMBER } from "../display/panelModels";
import { redactPaths } from "./redactPaths";

// Each pattern starts only where its run of characters starts: a long line would otherwise take quadratic time.

/** Anything with a scheme: it can name a host, a user and a token. */
const URL_PATTERN = /(?<![a-z0-9+.-])[a-z][a-z0-9+.-]*:\/\/[^\s'"`<>]+/gi;
/** A run of hex digits and colons that could be an IPv6 or MAC address. */
const COLON_GROUPS = /(?<![\w.])(?<!::)(?=[0-9a-f]{0,4}:[0-9a-f]{0,4}:)[0-9a-f:]+(?!\w)/gi;
const IPV4_PATTERN = /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?!\.?\d)/g;
const EMAIL_PATTERN = /(?<![^\s@'"`<>()])[^\s@'"`<>()]+@(?:<ip>|[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b)/gi;
/** A name that a DNS lookup failed for, or one of a home network. */
const HOST_PATTERN =
  /(\b(?:ENOTFOUND|EAI_AGAIN) )[^\s'"`<>]+|(?<![\w.-])[\w-]+(?:\.[\w-]+)*\.(?:local|lan|fritz\.box|home\.arpa)\b/gi;
/** The serial number in the description of a port: `<serial> (USB 0x1a86:0x5722)`. */
const SERIAL_PATTERN = /(?<![^\s()])[^\s()]+(?= \(USB 0x[0-9a-f]{4}:0x[0-9a-f]{4}\))/gi;

/**
 * Mask an IPv6 or MAC address; times such as `10:00:00` stay.
 * @param match the run of hex digits and colons
 * @returns `<ip>` for an address, else the run itself
 */
function maskColonGroups(match: string): string {
  const end = match.endsWith(":") && !match.endsWith("::") ? ":" : "";
  const address = match.slice(0, match.length - end.length);
  const isIpv6 = address.includes("::") ? /[0-9a-f]/i.test(address) : address.split(":").length === 8;
  const isMac = /^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(address);
  return isIpv6 || isMac ? `<ip>${end}` : match;
}

/**
 * Mask a serial number; one that names a model stays, as do the names a port is described by.
 * @param word what stands in front of the USB IDs
 * @returns the word or `<serial>`
 */
function maskSerial(word: string): string {
  return BY_SERIAL_NUMBER.has(word) || word === "BeadaPanel" || word.endsWith('"') ? word : "<serial>";
}

/**
 * Mask everything private in the text of a log.
 * @param text the log
 * @returns the masked log
 */
export function redactReport(text: string): string {
  const addresses = text
    .replace(URL_PATTERN, "<url>")
    .replace(SERIAL_PATTERN, maskSerial)
    .replace(/\bserial:[^\s'"`]+/g, "serial:<serial>")
    .replace(IPV4_PATTERN, "<ip>")
    .replace(COLON_GROUPS, maskColonGroups)
    // The interface of a link-local address.
    .replace(/<ip>%[\w.-]+/g, "<ip>")
    .replace(EMAIL_PATTERN, "<email>")
    .replace(HOST_PATTERN, "$1<host>");
  return redactPaths(addresses);
}
