/**
 * The dark mode of the display: against burn-in of the panel (weeks of strong white left marks in it) and for a screen
 * that is less conspicuous at night. While it is active every picture is turned into shades of grey and the bright
 * areas are dimmed a little, whatever source it comes from. It is applied once, to the finished picture on its way to
 * the panel (the scene of the app, the frame pipeline of the server), never in a card or in a source.
 *
 * It runs from one time of day to another, or all day. The times are minutes since midnight in the local time of the
 * machine that renders (the PC, or the container with its `TZ`). Pure, no DOM, no Electron; shared by the app and the
 * server.
 */

import * as z from "zod";
import type { RgbaImage } from "./rgb565";

/** A time of day in minutes since midnight (0 = 00:00, 1439 = 23:59). */
export const DayMinuteSchema = z.number().int().min(0).max(1439);

/** Minutes in a day. */
export const MINUTES_PER_DAY = 1440;

/** The dark mode as it is saved: switched on or off, and the daily period it is active in. */
export interface DarkModeSetting {
  readonly enabled: boolean;
  /** The minute the dark mode starts at. */
  readonly from: number;
  /** The minute it ends at (the period may run past midnight). */
  readonly to: number;
}

/** Off by default; when it is switched on it starts out as "all day" (00:00 to 00:00). */
export const DARK_MODE_DEFAULT: DarkModeSetting = { enabled: false, from: 0, to: 0 };

/** Up to this grey (0 to 255) a picture keeps its brightness; only what is brighter is dimmed. */
export const DARK_KNEE = 128;

/** The grey a white pixel gets (about 78 % of the full brightness). */
export const DARK_WHITE = 200;

/**
 * The minute of the day of a moment.
 * @param moment the moment
 * @returns the minutes since local midnight (seconds are not counted)
 */
export function minuteOfDay(moment: Date): number {
  return moment.getHours() * 60 + moment.getMinutes();
}

/**
 * Whether the dark mode is on at a moment. 00:00 to 00:00 is all day; any other period with the same start and end is
 * empty, and a period whose end is before its start runs through midnight (22:00 to 06:00).
 * @param setting the saved dark mode
 * @param moment the moment to look at
 * @returns true while the pictures are to be darkened
 */
export function isDarkModeActive(setting: DarkModeSetting, moment: Date): boolean {
  if (!setting.enabled) return false;
  const { from, to } = setting;
  if (from === to) return from === 0;
  const now = minuteOfDay(moment);
  return from < to ? now >= from && now < to : now >= from || now < to;
}

/**
 * A time of day as the text of a time field.
 * @param minute minutes since midnight (0 to 1439)
 * @returns "HH:MM"
 */
export function formatDayMinute(minute: number): string {
  const clamped = Math.min(MINUTES_PER_DAY - 1, Math.max(0, Math.trunc(minute)));
  const hours = String(Math.floor(clamped / 60)).padStart(2, "0");
  const minutes = String(clamped % 60).padStart(2, "0");
  return `${hours}:${minutes}`;
}

/**
 * The time of day a time field holds.
 * @param text the value of the field ("HH:MM", "" while it is empty or unfinished)
 * @param fallback the minute to take when the text is not a valid time
 * @returns minutes since midnight (0 to 1439)
 */
export function parseDayMinute(text: string, fallback: number): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!match) return fallback;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : fallback;
}

/**
 * The dark mode the controls of a form show (the switch and the two time fields). A time field that is empty or
 * unfinished keeps the time it had.
 * @param enabled the state of the switch
 * @param fromText the value of the start field
 * @param toText the value of the end field
 * @param previous the setting before, for a field that holds no valid time
 * @returns the setting to take over and save
 */
export function darkModeFromFields(
  enabled: boolean,
  fromText: string,
  toText: string,
  previous: DarkModeSetting,
): DarkModeSetting {
  return { enabled, from: parseDayMinute(fromText, previous.from), to: parseDayMinute(toText, previous.to) };
}

/** The grey a grey of the picture becomes: unchanged up to the knee, then the rest is compressed down to DARK_WHITE. */
const DIMMED: Uint8Array = (() => {
  const table = new Uint8Array(256);
  for (let grey = 0; grey < 256; grey++) {
    table[grey] =
      grey <= DARK_KNEE
        ? grey
        : Math.round(DARK_KNEE + ((grey - DARK_KNEE) * (DARK_WHITE - DARK_KNEE)) / (255 - DARK_KNEE));
  }
  return table;
})();

/**
 * The grey of a pixel (the brightness the eye sees: green counts most, blue least).
 * @param r red, 0 to 255
 * @param g green, 0 to 255
 * @param b blue, 0 to 255
 * @returns the grey, 0 to 255 (the three weights add up to 256)
 */
export function greyOf(r: number, g: number, b: number): number {
  return (r * 54 + g * 183 + b * 19) >> 8;
}

/**
 * Darken a picture in place: every pixel becomes a dimmed grey, alpha stays. The caller owns the buffer (the
 * `ImageData` of a read-back, or a copy of a source picture).
 * @param data the RGBA bytes
 * @returns the same bytes
 */
export function darkenPixels<T extends Uint8ClampedArray | Uint8Array>(data: T): T {
  for (let i = 0; i + 3 < data.length; i += 4) {
    const grey = DIMMED[greyOf(data[i]!, data[i + 1]!, data[i + 2]!)]!;
    data[i] = grey;
    data[i + 1] = grey;
    data[i + 2] = grey;
  }
  return data;
}

/**
 * A darkened copy of a picture; the picture itself stays as it is (the server keeps it for the next change).
 * @param image the picture
 * @returns a new picture of the same size
 */
export function darkenedCopy(image: RgbaImage): RgbaImage {
  return { data: darkenPixels(new Uint8ClampedArray(image.data)), width: image.width, height: image.height };
}

/** The CSS filter that makes a colour preview look about like the darkened picture (the exact grey is only on the panel). */
export const DARK_PREVIEW_FILTER = `grayscale(1) brightness(${(DARK_WHITE / 255).toFixed(2)})`;
