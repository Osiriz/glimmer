/**
 * The three HID displays that share one text protocol (here "the text panels"): the Thermaltake 6" LCD Panel Kit
 * (`264a:2347`), the Cooler Master Core LCD 6" (`2516:023a`) and AIGO's Xingcanchen case screen (`1d6b:0103`). All take
 * an HTTP-like text command (`POST conn 1`, headers, an empty line, JSON) framed as
 * `5A | length u16 BE | text | checksum | 5A`, and a baseline JPEG in slices of 1000 bytes, one report each.
 *
 * The facts come from three projects, read on 2026-12-29 (facts only, no code copied): Thermaltake's protocol from
 * thermaltake-6inch-lcd-linux (MIT), the Cooler Master's from corelcd-linux (MIT), AIGO's from libre-panel (GPL-3.0), which
 * credits LanScreen (MIT) as its second source. Where the three differ, the config below carries it as data.
 *
 * Answers are read leniently, because none of the sources checks the length or the checksum of an answer: a firmware that
 * differs there must not be locked out. Only the status line decides, and a wrong length or checksum is only noted.
 */

import type { DisplaySize } from "../panelDriver";

/** The vendor and product ID of one of the text panels. */
export interface TextPanelIds {
  readonly usbVendorId: number;
  readonly usbProductId: number;
}

/** The protocol of a text panel. */
export type TextPanelProtocol = "thermaltake" | "coolerMaster" | "aigo";

/** Which report ID a kind of write takes on, where the display numbers its reports. */
export interface WriteReportIds {
  readonly command?: number;
  readonly picture?: number;
}

/** What differs between the displays, beside what they share. */
export interface TextPanelConfig {
  readonly protocol: TextPanelProtocol;
  readonly ids: TextPanelIds;
  /** The diagonal of the panel. */
  readonly inches: string;
  /** The picture the panel takes, in portrait (the short side first). */
  readonly portrait: DisplaySize;
  /** The bytes of one report, without the report ID. */
  readonly reportBytes: number;
  readonly writeReportIds: WriteReportIds;
  /** The report ID of an answer, which is taken off; undefined for unnumbered reports. */
  readonly answerReportId?: number;
  /** The bytes before the JPEG of a picture report. */
  readonly pictureDataOffset: number;
  /** The two length bytes of a picture header are always these, also for the last slice. */
  readonly pictureLengthFixed?: readonly [number, number];
  /** Otherwise they are the slice's bytes plus this; 0 where the length is fixed. */
  readonly pictureLengthAddend: number;
  /** The counter byte of a picture header is fixed (AIGO writes `34`). */
  readonly pictureCounterFixed?: number;
  /** The biggest JPEG the panel takes. */
  readonly maxJpegBytes: number;
  /** The `Date` header, in this unit; `none` for Thermaltake, whose source sends none. */
  readonly date: "none" | "seconds" | "milliseconds";
  /** Where the sequence numbers start, and whether every command counts up (Thermaltake uses one fixed number). */
  readonly seqStart: number;
  readonly seqSteps: boolean;
  /** `ContentType` and `ContentLength=0` also for a command without a body (Thermaltake sends them, AIGO does not). */
  readonly emptyBodyHeaders: boolean;
  /** The command that wakes the display, with its body, and how long to wait after it; AIGO takes nothing before it. */
  readonly wake?: { readonly name: string; readonly body: string; readonly pauseMs: number };
  /** Whether old answers are thrown away before the first command is judged (AIGO, after `power`). */
  readonly discardStaleAnswers?: true;
  /** The brightness is a command of the display (Thermaltake); where not, the pixels are darkened. */
  readonly brightnessCommand?: true;
  /** The keepalive command, with its body, that keeps the link (AIGO); it is also sent before a picture when this much
   *  time has passed. With the resend below, the largest distance between two heartbeats stays under 5 s. */
  readonly heartbeat?: { readonly name: string; readonly body: string; readonly afterMs: number };
  /** How long to wait after the start, before the first picture (Cooler Master, as its source). */
  readonly pauseAfterStartMs?: number;
  /** A screen that already shows pictures may refuse `realtimeDisplay` again; the answer to `conn` says so. */
  readonly toleratesAlreadyShowing?: true;
  /** A cooler whose own software must be closed (D137). */
  readonly makerSoftware?: true;
  /** The resend of the send loop: how long after the last transfer the picture or the heartbeat goes out again. */
  readonly resendMs: number;
}

/** The bytes of one slice of a picture. */
export const SLICE_BYTES = 1000;

/** The longest answer that is taken, far above what an answer needs. */
export const REPLY_TEXT_MAX = 512;

/** The byte that starts and ends a frame. */
export const FRAME_START = 0x5a;
/** The byte that escapes it. */
export const FRAME_ESCAPE = 0x5b;

/** The Thermaltake 6" LCD Panel Kit (View 600 TG). */
const THERMALTAKE: TextPanelConfig = {
  protocol: "thermaltake",
  ids: { usbVendorId: 0x264a, usbProductId: 0x2347 },
  inches: "6",
  portrait: { width: 540, height: 1110 },
  reportBytes: 1024,
  writeReportIds: {},
  pictureDataOffset: 24,
  pictureLengthFixed: [0x03, 0xfd],
  pictureLengthAddend: 0,
  maxJpegBytes: 0xc7fff,
  date: "none",
  seqStart: 112,
  seqSteps: false,
  emptyBodyHeaders: true,
  brightnessCommand: true,
  resendMs: 2000,
};

/** The Cooler Master Core LCD 6" (MasterLiquid). Its bootloader shows as `33c3:6677` and is never sent anything. */
const COOLER_MASTER: TextPanelConfig = {
  protocol: "coolerMaster",
  ids: { usbVendorId: 0x2516, usbProductId: 0x023a },
  inches: "6",
  portrait: { width: 480, height: 960 },
  reportBytes: 1023,
  writeReportIds: { command: 0x1e, picture: 0x1f },
  answerReportId: 0x20,
  pictureDataOffset: 23,
  pictureLengthAddend: 20,
  maxJpegBytes: 0x28000,
  date: "seconds",
  seqStart: 1,
  seqSteps: true,
  emptyBodyHeaders: false,
  pauseAfterStartMs: 200,
  makerSoftware: true,
  resendMs: 2000,
};

/** AIGO's Xingcanchen case screen. Its vendor ID belongs to any Linux gadget: only a product that names AIGO counts. */
const AIGO: TextPanelConfig = {
  protocol: "aigo",
  ids: { usbVendorId: 0x1d6b, usbProductId: 0x0103 },
  // Not named by a source: other displays with 1920x462 have 9.16" to 9.2".
  inches: "9.2",
  portrait: { width: 462, height: 1920 },
  reportBytes: 1024,
  writeReportIds: {},
  pictureDataOffset: 24,
  pictureLengthAddend: 21,
  pictureCounterFixed: 0x34,
  maxJpegBytes: 512 * 1024,
  date: "milliseconds",
  seqStart: 0,
  seqSteps: true,
  emptyBodyHeaders: false,
  wake: { name: "POST power 1", body: '{"event":"resume"}', pauseMs: 100 },
  discardStaleAnswers: true,
  heartbeat: { name: "STATE all 1", body: '{"heartbeat":1}', afterMs: 2000 },
  toleratesAlreadyShowing: true,
  resendMs: 2500,
};

/** The three displays, by their protocol. */
export const TEXT_PANELS: Readonly<Record<TextPanelProtocol, TextPanelConfig>> = {
  thermaltake: THERMALTAKE,
  coolerMaster: COOLER_MASTER,
  aigo: AIGO,
};

/**
 * The config of a display with these USB IDs.
 * @param usbVendorId the vendor ID
 * @param usbProductId the product ID
 * @returns the config, undefined for every other display
 */
export function textPanelOf(usbVendorId?: number, usbProductId?: number): TextPanelConfig | undefined {
  return Object.values(TEXT_PANELS).find(
    (config) => config.ids.usbVendorId === usbVendorId && config.ids.usbProductId === usbProductId,
  );
}

/**
 * Whether a product name names AIGO's screen, whose vendor ID belongs to any Linux gadget.
 * @param productName what the device says about itself, undefined when unknown
 * @returns true for a name that contains "aigo" ignoring case
 */
export function namesAigo(productName: string | undefined): boolean {
  return (productName ?? "").toLowerCase().includes("aigo");
}

/**
 * Wrap a command in the frame the panels take: `5A | length u16 BE | text | sum8 | 5A`, with `5A` escaped as `5B 01` and
 * `5B` as `5B 02` between the markers. The length counts the bytes of the text plus 5, before escaping; the checksum is
 * the sum of the length bytes and the text.
 * @param text the command text, lines ending in CR LF
 * @returns the framed bytes, without the zero padding of a report
 * @throws Error when the command does not fit into the frame
 */
export function frameText(text: string): Uint8Array {
  const content = new TextEncoder().encode(text);
  if (content.length + 5 > 0xffff) throw new Error("The command is too long for the frame.");
  const inner = new Uint8Array(content.length + 3);
  inner[0] = (content.length + 5) >> 8;
  inner[1] = (content.length + 5) & 0xff;
  inner.set(content, 2);
  inner[inner.length - 1] = sumOf(inner.subarray(0, inner.length - 1));
  const out = new Uint8Array(2 * inner.length + 2);
  out[0] = FRAME_START;
  let at = 1;
  for (const byte of inner) {
    if (byte === FRAME_START) {
      out[at++] = FRAME_ESCAPE;
      out[at++] = 0x01;
    } else if (byte === FRAME_ESCAPE) {
      out[at++] = FRAME_ESCAPE;
      out[at++] = 0x02;
    } else {
      out[at++] = byte;
    }
  }
  out[at] = FRAME_START;
  return out.subarray(0, at + 1);
}

/**
 * The text of an answer, leniently: the bytes between the first two markers, unescaped, whatever its length field says. A
 * wrong length or checksum is only noted, never an error.
 * @param report one report of the display
 * @param maxTextBytes the longest text that is taken
 * @returns the text and what broke, null when the report holds no frame
 */
export function unframeReport(
  report: Uint8Array,
  maxTextBytes: number,
): { text: string; lengthWrong: boolean; sumWrong: boolean } | null {
  const start = report.indexOf(FRAME_START);
  if (start === -1) return null;
  const end = report.indexOf(FRAME_START, start + 1);
  if (end === -1) return null;
  const inner: number[] = [];
  for (let at = start + 1; at < end; at++) {
    const byte = report[at]!;
    if (byte === FRAME_ESCAPE) {
      const next = report[at + 1];
      if (next === 0x01) {
        inner.push(FRAME_START);
        at++;
        continue;
      }
      if (next === 0x02) {
        inner.push(FRAME_ESCAPE);
        at++;
        continue;
      }
    }
    inner.push(byte);
  }
  // The length names the whole frame: the two markers included, so the bytes between them are two fewer.
  const length = ((inner[0] ?? 0) << 8) + (inner[1] ?? 0);
  const lengthWrong = inner.length !== length - 2 || length - 5 > maxTextBytes;
  const body = inner.slice(2, Math.max(inner.length - 1, 2));
  const sumWrong = inner.length > 3 && inner[inner.length - 1] !== sumOf(inner.slice(0, inner.length - 1));
  return {
    text: new TextDecoder("utf-8", { fatal: false }).decode(Uint8Array.from(body.slice(0, maxTextBytes))),
    lengthWrong,
    sumWrong,
  };
}

/**
 * The sum of bytes, as the frame's checksum counts it.
 * @param bytes the bytes
 * @returns the sum modulo 256
 */
function sumOf(bytes: Uint8Array | readonly number[]): number {
  let sum = 0;
  for (const byte of bytes) sum = (sum + byte) & 0xff;
  return sum;
}

/**
 * The text of one command, in the manner of an HTTP request: the command, `SeqNumber`, `Date` where the display takes it,
 * and, for a body, `ContentType` and `ContentLength`; lines end in CR LF, an empty line, the body.
 * @param config the display
 * @param name the first line, for example `POST conn 1`
 * @param body the JSON body, undefined for none
 * @param seq the command's sequence number
 * @param now the time of day in milliseconds since 1970
 * @returns the text
 */
export function commandText(
  config: TextPanelConfig,
  name: string,
  body: string | undefined,
  seq: number,
  now: number,
): string {
  const lines = [name, `SeqNumber=${seq}`];
  if (config.date === "seconds") lines.push(`Date=${Math.floor(now / 1000)}`);
  if (config.date === "milliseconds") lines.push(`Date=${Math.floor(now)}`);
  if (body !== undefined || config.emptyBodyHeaders) {
    lines.push(
      "ContentType=json",
      `ContentLength=${body === undefined ? 0 : new TextEncoder().encode(body).length}`,
    );
  }
  return `${lines.join("\r\n")}\r\n\r\n${body ?? ""}`;
}

/**
 * One command as the report it is sent in, zero-padded.
 * @param config the display
 * @param text the command text
 * @returns the report
 * @throws Error when the command does not fit into one report
 */
export function commandReport(config: TextPanelConfig, text: string): Uint8Array {
  const frame = frameText(text);
  if (frame.length > config.reportBytes) throw new Error("The command does not fit into one report.");
  const report = new Uint8Array(config.reportBytes);
  report.set(frame);
  return report;
}

/**
 * What an answer says. Only the status line decides; a broken body is not an error, because it is never parsed.
 * @param text the answer's text
 * @param seq the sequence number of the command it answers
 * @returns whether it succeeded, null when it answers another command (a late `AckNumber` of before)
 */
export function parseReply(text: string, seq: number): boolean | null {
  const first = text.replace(/\r?\n[\s\S]*/, "");
  const ack = text
    .split(/\r?\n/)
    .find((line) => line.trim().startsWith("AckNumber="))
    ?.trim()
    .slice("AckNumber=".length);
  // An answer of an earlier command comes first sometimes; the right one is waited for.
  if (ack !== undefined && ack !== String(seq + 1)) return null;
  return first.trim().split(/\s+/)[1] === "200";
}

/**
 * Whether an answer says the display already shows the pictures it is sent (`"realtimeDisplay":1` or `true`).
 * @param text the answer's text
 * @returns true when so
 */
export function showsRealtimeDisplay(text: string): boolean {
  const flat = text.replaceAll(" ", "").replaceAll("\t", "");
  return flat.includes('"realtimeDisplay":1') || flat.includes('"realtimeDisplay":true');
}

/**
 * The reports of one picture: the JPEG in slices of 1000 bytes, one report each, the last zero-padded.
 * @param config the display
 * @param jpeg the picture
 * @param counter the picture's counter, 0 to 59
 * @returns the reports, one per slice
 */
export function pictureReports(config: TextPanelConfig, jpeg: Uint8Array, counter: number): Uint8Array[] {
  const count = Math.ceil(jpeg.length / SLICE_BYTES);
  const reports: Uint8Array[] = [];
  for (let index = 0; index < count; index++) {
    const piece = jpeg.subarray(index * SLICE_BYTES, Math.min((index + 1) * SLICE_BYTES, jpeg.length));
    const report = new Uint8Array(config.reportBytes);
    report[0] = 0x5c;
    const length = config.pictureLengthFixed
      ? config.pictureLengthFixed[0] * 256 + config.pictureLengthFixed[1]
      : piece.length + config.pictureLengthAddend;
    report[1] = (length >> 8) & 0xff;
    report[2] = length & 0xff;
    report[3] = config.pictureCounterFixed ?? counter;
    report[4] = (count >> 8) & 0xff;
    report[5] = count & 0xff;
    report[6] = (index >> 8) & 0xff;
    report[7] = index & 0xff;
    report[8] = 1;
    report.set(piece, config.pictureDataOffset);
    reports.push(report);
  }
  return reports;
}
