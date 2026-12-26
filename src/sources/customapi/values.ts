/**
 * What a value of the answer means: a number, a yes or no, a time. An API writes them in many ways (XML knows only
 * text), so each reader takes the usual spellings and answers with null for anything else.
 */

import type { DataValue } from "./answer";
import { isDataObject } from "./answer";
import type { Display } from "./model";

/** Oldest and newest time accepted: anything else is no time. */
const MIN_TIME = Date.UTC(1990, 0, 1);
const MAX_TIME = Date.UTC(2100, 0, 1);
/** A Unix time below this is in seconds, from here on in milliseconds. */
const UNIX_MS_FROM = 1e11;

const PLAIN_NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d{1,3})?$/i;
/**
 * A number at the start of a text with a unit behind it; a comma may be the decimal separator. Not the start of something
 * longer such as "1 234", "12:30" or "2026-12-25".
 */
const LEADING_NUMBER =
  /^(?![+-]?0x[\da-f])([+-]?\d{1,15})(?:([.,])(\d{1,15}))?(?:(e[+-]?\d{1,3})|(?!e[+-]?\d))(?=$|[^\d.,])(?![\s'’:/-]?\d)/i;
/** A whole number: beyond the safe integers it is an id or the like, which only its digits say exactly. */
const WHOLE_NUMBER = /^[+-]?\d+$/;
const ISO_TIME =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:[.,]\d{1,9})?)?\s?(?:Z|[+-]\d{2}:?\d{2})?)?$/i;
const MAIL_TIME = /^(?:[a-z]{3}, )?\d{1,2} [a-z]{3} \d{4} \d{2}:\d{2}/i;

const TRUE_WORDS = new Set(["true", "yes", "on", "1"]);
const FALSE_WORDS = new Set(["false", "no", "off", "0"]);

/** A name that says the value is a time; a number alone does not. */
const TIME_NAME = /time|date|stamp|updated|created|modified|expires|since|until|seen|last|_at$|At$/;
/** A name that says that true is bad news. */
const FAULT_NAME = /fault|error|alarm|fail|problem|issue|warn|offline|leak/i;

/**
 * A value as a number.
 * @param value the value
 * @returns the number, null when it is none
 */
export function numberOf(value: DataValue | undefined): number | null {
  let number = Number.NaN;
  if (typeof value === "number") number = value;
  else if (typeof value === "string") {
    const text = value.trim();
    if (PLAIN_NUMBER.test(text)) number = Number(text);
    else {
      const [, whole = "", separator, fraction = "", exponent = ""] = LEADING_NUMBER.exec(text) ?? [];
      // "1,234" can be both 1.234 and 1234: better nothing than a wrong number.
      if (whole !== "" && !(separator === "," && fraction.length === 3))
        number = Number(`${whole}.${fraction}${exponent}`);
    }
  }
  return Number.isFinite(number) ? number : null;
}

/**
 * A value as a yes or no.
 * @param value the value
 * @returns true or false, null when it is neither
 */
export function booleanOf(value: DataValue | undefined): boolean | null {
  if (typeof value === "boolean") return value;
  if (typeof value !== "string" && typeof value !== "number") return null;
  const word = String(value).trim().toLowerCase();
  if (TRUE_WORDS.has(word)) return true;
  return FALSE_WORDS.has(word) ? false : null;
}

/**
 * A value as a time: ISO 8601, the form of e-mails and feeds, or a Unix time in seconds or milliseconds.
 * @param value the value
 * @returns epoch ms, null when it is no time
 */
export function timeOf(value: DataValue | undefined): number | null {
  let time = Number.NaN;
  const text = typeof value === "string" ? value.trim() : "";
  if (typeof value === "number" || /^\d{9,13}(?:\.\d+)?$/.test(text)) {
    const unix = Number(value);
    time = unix < UNIX_MS_FROM ? unix * 1000 : unix;
  } else if (ISO_TIME.test(text)) {
    // A date alone means the day here, not midnight in Greenwich.
    // ISO 8601 also allows a comma before the fraction of a second, Date.parse does not.
    const iso = text.replace(" ", "T").replace(/\s/, "").replace(",", ".");
    time = Date.parse(text.length === 10 ? `${text}T00:00:00` : iso);
  } else if (MAIL_TIME.test(text)) {
    time = Date.parse(text);
  }
  return time >= MIN_TIME && time < MAX_TIME ? Math.round(time) : null;
}

/** A number as it is, the display a detected number starts with. */
export const PLAIN_FIGURE: Extract<Display, { kind: "number" }> = {
  kind: "number",
  show: "figure",
  format: { type: "plain", unit: "", factor: 1, decimals: null },
  min: null,
  max: null,
  alert: { when: "above", warn: null, critical: null },
};

/**
 * The display a value of the sample starts with; the user can pick another one. A text such as "007" stays a text.
 * @param name the name of the value in the answer
 * @param value the value of the sample
 * @returns the display, null for an object, which has no value of its own
 */
export function detectDisplay(name: string, value: DataValue): Display | null {
  if (isDataObject(value)) return null;
  if (Array.isArray(value)) return { kind: "count" };
  const isWord = typeof value === "string" && /^(?:true|false)$/i.test(value.trim());
  if (typeof value === "boolean" || isWord) {
    return { kind: "boolean", meaning: FAULT_NAME.test(name) ? "bad" : "good" };
  }
  const text = typeof value === "string" ? value.trim() : "";
  const isLong = WHOLE_NUMBER.test(text) && !Number.isSafeInteger(Number(text));
  const isNumber =
    typeof value === "number" || (PLAIN_NUMBER.test(text) && !/^[+-]?0\d/.test(text) && !isLong);
  if (timeOf(value) !== null && (!isNumber || TIME_NAME.test(name)))
    return { kind: "time", show: "relative" };
  return isNumber ? PLAIN_FIGURE : { kind: "text" };
}
