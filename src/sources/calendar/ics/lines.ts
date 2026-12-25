/**
 * The lines of an iCalendar file (RFC 5545, section 3.1): folded lines are joined, and a line is taken apart into its
 * name, parameters and value. Everything is one pass over the text, whatever it holds.
 */

import { CALENDAR_TEXT_MAX_LENGTH } from "../model";

/** One line, `NAME;PARAMETER=value:VALUE`. */
export interface ContentLine {
  /** In upper case. */
  readonly name: string;
  /** The parameters by their name in upper case, without quotes (of several values the first). */
  readonly parameters: ReadonlyMap<string, string>;
  /** As written. */
  readonly value: string;
}

/** Shared by all lines without parameters. */
const NO_PARAMETERS: ReadonlyMap<string, string> = new Map();

const TAB = 0x09;
const LINE_FEED = 0x0a;
const CARRIAGE_RETURN = 0x0d;
const SPACE = 0x20;
const BACKSLASH = 0x5c;

/**
 * Join the folded lines of a file.
 * @param text the file
 * @yields {string} each line that is not empty, without its line break
 */
export function* unfoldedLines(text: string): Generator<string, void, undefined> {
  let line = "";
  let position = 0;
  while (position < text.length) {
    const newline = text.indexOf("\n", position);
    const next = newline === -1 ? text.length : newline + 1;
    let end = newline === -1 ? text.length : newline;
    if (end > position && text.charCodeAt(end - 1) === CARRIAGE_RETURN) end -= 1;
    const first = text.charCodeAt(position);
    if (first === SPACE || first === TAB) {
      line += text.slice(position + 1, end);
    } else {
      if (line !== "") yield line;
      line = text.slice(position, end);
    }
    position = next;
  }
  if (line !== "") yield line;
}

/**
 * The name of a line, read on its own because most lines of a file are of no interest.
 * @param line an unfolded line
 * @returns the name in upper case, "" when the line has neither parameters nor a value
 */
export function nameOf(line: string): string {
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === ":" || char === ";") return line.slice(0, index).trim().toUpperCase();
  }
  return "";
}

/**
 * Take a line apart. A colon or semicolon inside a quoted parameter does not end it.
 * @param line an unfolded line
 * @returns its parts, or null when it has no value
 */
export function readLine(line: string): ContentLine | null {
  let quoted = false;
  let partStart = -1;
  let parameters: Map<string, string> | null = null;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') quoted = !quoted;
    if (quoted || (char !== ":" && char !== ";")) continue;
    if (partStart !== -1) {
      const part = line.slice(partStart, index);
      const equals = part.indexOf("=");
      if (equals !== -1) {
        parameters ??= new Map();
        parameters.set(part.slice(0, equals).trim().toUpperCase(), firstValue(part.slice(equals + 1)));
      }
    }
    partStart = index + 1;
    if (char === ":") {
      return { name: nameOf(line), parameters: parameters ?? NO_PARAMETERS, value: line.slice(partStart) };
    }
  }
  return null;
}

/**
 * The first value of a parameter.
 * @param text the values as written
 * @returns the value without its quotes
 */
function firstValue(text: string): string {
  const trimmed = text.trim();
  const quoted = trimmed.startsWith('"');
  const end = trimmed.indexOf(quoted ? '"' : ",", 1);
  return trimmed.slice(quoted ? 1 : 0, end === -1 ? undefined : end).trim();
}

/**
 * A text value for one line on a display: escapes are resolved, line breaks, control characters and runs of blanks
 * become one space. The result is a new string and does not keep the file in memory.
 * @param value the value as written
 * @returns the text, trimmed and at most CALENDAR_TEXT_MAX_LENGTH characters long
 */
export function plainText(value: string): string {
  const codes: number[] = [];
  let blank = false;
  for (let index = 0; index < value.length && codes.length < CALENDAR_TEXT_MAX_LENGTH; index += 1) {
    let code = value.charCodeAt(index);
    if (code === BACKSLASH) {
      const escaped = value.charAt(index + 1);
      if (escaped !== "" && "nN,;\\".includes(escaped)) {
        code = escaped === "n" || escaped === "N" ? LINE_FEED : escaped.charCodeAt(0);
        index += 1;
      }
    }
    if (isBlank(code)) {
      blank = codes.length > 0;
    } else {
      if (blank) codes.push(SPACE);
      blank = false;
      codes.push(code);
    }
  }
  const text = String.fromCharCode(...codes.slice(0, CALENDAR_TEXT_MAX_LENGTH));
  // The cut may leave the first half of a character that takes two units.
  return /[\uD800-\uDBFF]$/.test(text) ? text.slice(0, -1) : text;
}

/**
 * Whether a character shows nothing or changes the direction of the text around it.
 * @param code its UTF-16 code unit
 * @returns true for blanks, control characters, line separators and direction overrides
 */
function isBlank(code: number): boolean {
  return (
    code <= SPACE ||
    (code >= 0x7f && code <= 0xa0) ||
    code === 0x200b ||
    (code >= 0x2028 && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069) ||
    code === 0xfeff
  );
}

/**
 * The text of a calendar file. A file that is no valid UTF-8 may have been folded in the middle of a character, which
 * the standard allows; if that is not the reason either, it is read as windows-1252 like the files of old programs.
 * @param bytes the file
 * @returns its text, without a byte order mark
 */
export function decodeCalendarBytes(bytes: Uint8Array): string {
  return (
    decodeUtf8(bytes) ?? decodeUtf8(unfoldedBytes(bytes)) ?? new TextDecoder("windows-1252").decode(bytes)
  );
}

/**
 * Decode UTF-8 strictly.
 * @param bytes the bytes
 * @returns the text, or null when the bytes are no valid UTF-8
 */
function decodeUtf8(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/**
 * Join folded lines before the text is decoded.
 * @param bytes the file
 * @returns the file without its folds
 */
function unfoldedBytes(bytes: Uint8Array): Uint8Array {
  const result = new Uint8Array(bytes.length);
  let length = 0;
  let index = 0;
  while (index < bytes.length) {
    const breakLength = bytes[index] === CARRIAGE_RETURN && bytes[index + 1] === LINE_FEED ? 2 : 1;
    const next = bytes[index + breakLength];
    if (bytes[index + breakLength - 1] === LINE_FEED && (next === SPACE || next === TAB)) {
      index += breakLength + 1;
    } else {
      result.set(bytes.subarray(index, index + 1), length);
      length += 1;
      index += 1;
    }
  }
  return result.subarray(0, length);
}
