// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2021 Matthieu Houdebine (mathoudebine) and contributors (turing-smart-screen-python, the original)
// Copyright (C) 2026 Leonard Flake (TypeScript port and changes)

/**
 * The protocol of the displays that are plain USB devices ("Win207"), after library/lcd/lcd_comm_turing_usb.py and
 * the documentation of the manufacturer (https://github.com/xushouzun/TurzxOpenSource, docs/win207-protocol.md, MIT).
 * The same firmware runs in the products of Turing/TURZX and of Lian Li (decision D137).
 *
 * Every command is a header of 512 bytes, encrypted with a key everybody knows, with the picture right behind it; the
 * panel answers with the number of the command. It only takes whole pictures, as PNG or JPEG. The firmware shows a PNG in a
 * layer over the JPEG, so an old PNG has to be cleared before a JPEG can be seen. Which of the two a model gets, how many
 * bytes a picture may take and which of them need the clock command first are in `usb/turingUsbModels.ts`.
 */

import { Orientation, type DisplaySize, type PanelCapabilities } from "../panelDriver";
import { desCbcEncrypt } from "../usb/des";
import { jpegWithinLimit } from "../usb/jpeg";
import { encodePng } from "../usb/png";
import { portraitSizeOf, type TuringUsbModel } from "../usb/turingUsbModels";
import type { UsbLink } from "../usb/usbBulkLink";
import { checkBrightness, PanelBase, type PictureRect } from "./panelBase";
import { pause } from "./panelTransactions";
import { TURNS_LANDSCAPE_PANEL, turnPixels, type QuarterTurns } from "./pixels";

export const TuringUsbCmd = {
  GET_VERSION: 10,
  SET_ORIENTATION: 13,
  SET_BRIGHTNESS: 14,
  SET_CLOCK: 51,
  STOP_CLOCK: 52,
  SHOW_JPEG: 101,
  SHOW_PNG: 102,
  STOP_LOCAL_VIDEO: 111,
  STOP_SLIDE_SHOW: 114,
  STOP_STREAM: 123,
} as const;

type Command = (typeof TuringUsbCmd)[keyof typeof TuringUsbCmd];

/** The key of the header, which is also its initialisation vector. */
const KEY = new TextEncoder().encode("slv3tuzx");
/** The plain header, rounded up to whole DES blocks. */
const PLAIN_BYTES = 504;
/** The header as it is sent, with two fixed bytes at the end. */
const HEADER_BYTES = 512;
const HEADER_END = [0xa1, 0x1a] as const;
/** The biggest picture the firmware takes. */
export const MAX_PICTURE_BYTES = 950_000;
/** How long a command waits for its answer. A command without one is not an error: not every firmware answers to all. */
export const REPLY_WAIT_MS = 2000;
/** The same after a picture, like the manufacturer: a later answer would be taken for the one of the next picture. */
export const PICTURE_REPLY_WAIT_MS = 5000;
/** How many packets are read while the answer to an older command or an empty packet comes first. */
const REPLY_READS = 4;
/** The time the firmware needs after the orientation, and after a PNG it does not answer to. */
const ORIENTATION_WAIT_MS = 50;
const SILENT_PNG_WAIT_MS = 100;

/** The clockwise quarter turns into the picture of a panel that is built in portrait; it is upside down. */
const TURNS_PORTRAIT_PANEL: Readonly<Record<Orientation, QuarterTurns>> = {
  [Orientation.PORTRAIT]: 2,
  [Orientation.REVERSE_PORTRAIT]: 0,
  [Orientation.LANDSCAPE]: 1,
  [Orientation.REVERSE_LANDSCAPE]: 3,
};

/** The driver of the Turing USB displays. */
export class LcdTuringUsb extends PanelBase {
  readonly capabilities: PanelCapabilities;
  private readonly link: UsbLink;
  private readonly model: TuringUsbModel;
  private readonly wallClock: () => number;
  private readonly maxPictureBytes: number;
  /** Whether a PNG of ours or of another program may lie over the JPEG layer. */
  private pngShown = true;

  /**
   * @param link the open USB device
   * @param model which display it is
   * @param wallClock the time of day in milliseconds since 1970
   * @param maxPictureBytes the biggest picture the firmware takes; the model's own when none is given
   */
  constructor(
    link: UsbLink,
    model: TuringUsbModel,
    wallClock: () => number = Date.now,
    maxPictureBytes = model.maxPictureBytes ?? MAX_PICTURE_BYTES,
  ) {
    super(link, portraitSizeOf(model));
    this.link = link;
    this.model = model;
    this.wallClock = wallClock;
    this.maxPictureBytes = maxPictureBytes;
    this.capabilities = {
      dimming: true,
      reset: false,
      pixelFormat: "rgba",
      partial: false,
      rectOverheadBytes: HEADER_BYTES,
      ...(model.makerSoftware ? { makerSoftware: true } : {}),
      ...(model.round ? { round: true } : {}),
    };
  }

  /**
   * Greet the panel. Its size is known from its product ID.
   * @returns the size of the panel in portrait
   */
  override async initSize(): Promise<DisplaySize> {
    await this.command(TuringUsbCmd.GET_VERSION);
    return this.getPortraitSize();
  }

  /** Stop what the panel plays on its own, so that it shows our pictures. */
  override async screenOn(): Promise<void> {
    for (const command of [
      TuringUsbCmd.STOP_STREAM,
      TuringUsbCmd.STOP_LOCAL_VIDEO,
      TuringUsbCmd.STOP_SLIDE_SHOW,
      // The Lian Li products first take the time, so their clock layer starts right (D137).
      ...(this.model.lianLi ? [TuringUsbCmd.SET_CLOCK] : []),
      TuringUsbCmd.STOP_CLOCK,
    ]) {
      await this.command(command, command === TuringUsbCmd.SET_CLOCK ? clockArgsOf(this.wallClock()) : []);
    }
  }

  /** @returns resolves once the backlight is off */
  screenOff(): Promise<void> {
    return this.setBrightness(0);
  }

  /**
   * Set the backlight.
   * @param level the brightness in percent
   * @returns resolves once the command is sent
   */
  setBrightness(level: number): Promise<void> {
    checkBrightness(level);
    const value = Math.floor((level * (this.model.maxBrightness ?? 100)) / 100);
    return this.command(TuringUsbCmd.SET_BRIGHTNESS, [value]);
  }

  /**
   * Remember the orientation: the firmware is told not to turn anything, the pictures are turned here.
   * @param orientation the target orientation
   * @returns resolves once the firmware is ready again
   */
  setOrientation(orientation: Orientation): Promise<void> {
    return this.wire.run(async () => {
      this.turnTo(orientation);
      await this.exchange(TuringUsbCmd.SET_ORIENTATION, [0]);
      await pause(ORIENTATION_WAIT_MS);
    });
  }

  /**
   * Send a picture.
   * @param pixels the pixels, RGBA
   * @param rect always the whole picture
   * @returns the bytes sent
   */
  protected async sendRect(pixels: Uint8Array, rect: PictureRect): Promise<number> {
    if (rect.width !== this.frame.width || rect.height !== this.frame.height) {
      throw new Error("The display only takes whole pictures.");
    }
    const { native } = this.model;
    const turns = (native.width > native.height ? TURNS_LANDSCAPE_PANEL : TURNS_PORTRAIT_PANEL)[
      this.orientation
    ];
    const picture = turnPixels(pixels, rect, 4, turns);
    if (!this.model.prefersJpeg) {
      const png = await encodePng(picture, native.width, native.height);
      if (png.length <= this.maxPictureBytes) {
        this.pngShown = true;
        return this.exchange(TuringUsbCmd.SHOW_PNG, u32(png.length), png);
      }
    }
    const jpeg = jpegWithinLimit(picture, native, this.maxPictureBytes);
    const cleared = this.pngShown ? await this.clearPng() : 0;
    this.pngShown = false;
    return cleared + (await this.exchange(TuringUsbCmd.SHOW_JPEG, u32(jpeg.length), jpeg));
  }

  /**
   * Make the PNG layer transparent.
   * @returns the bytes sent
   */
  private async clearPng(): Promise<number> {
    const { width, height } = this.model.native;
    const png = await encodePng(new Uint8Array(width * height * 4), width, height, false);
    if (!this.model.silentPng) return this.exchange(TuringUsbCmd.SHOW_PNG, u32(png.length), png);
    const sent = await this.send(TuringUsbCmd.SHOW_PNG, u32(png.length), png);
    await pause(SILENT_PNG_WAIT_MS);
    return sent;
  }

  /**
   * Send a command as a transaction of its own.
   * @param command the command
   * @param args its arguments
   */
  private async command(command: Command, args: readonly number[] = []): Promise<void> {
    await this.wire.run(() => this.exchange(command, args));
  }

  /**
   * Send a command and wait for its answer.
   * @param command the command
   * @param args its arguments
   * @param payload what follows the header
   * @returns the bytes sent
   */
  private async exchange(command: Command, args: readonly number[], payload?: Uint8Array): Promise<number> {
    const sent = await this.send(command, args, payload);
    for (let i = 0; i < REPLY_READS; i++) {
      const reply = await this.link.read(payload ? PICTURE_REPLY_WAIT_MS : REPLY_WAIT_MS);
      if (reply === null || reply[0] === command) break;
    }
    return sent;
  }

  /**
   * Send a command.
   * @param command the command
   * @param args its arguments
   * @param payload what follows the header
   * @returns the bytes sent
   */
  private async send(command: Command, args: readonly number[], payload?: Uint8Array): Promise<number> {
    const packet = new Uint8Array(HEADER_BYTES + (payload?.length ?? 0));
    packet.set(this.header(command, args));
    if (payload) packet.set(payload, HEADER_BYTES);
    await this.wire.write(packet);
    return packet.length;
  }

  /**
   * Build the header of a command.
   * @param command the command
   * @param args its arguments
   * @returns the encrypted header
   */
  private header(command: Command, args: readonly number[]): Uint8Array {
    const plain = new Uint8Array(PLAIN_BYTES);
    plain[0] = command;
    plain.set([0x1a, 0x6d], 2);
    new DataView(plain.buffer).setUint32(4, this.wallClock() - yesterday(this.wallClock()), true);
    plain.set(args, 8);
    const out = new Uint8Array(HEADER_BYTES);
    out.set(desCbcEncrypt(KEY, KEY, plain));
    out.set(HEADER_END, HEADER_BYTES - HEADER_END.length);
    return out;
  }
}

/**
 * The moment the time in the header counts from: midnight at the start of the previous day.
 * @param now the time of day in milliseconds since 1970
 * @returns that midnight, in milliseconds since 1970
 */
function yesterday(now: number): number {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1).getTime();
}

/**
 * The arguments of the clock command: year, month, day, hour, minute, second (local time), then the mode that only
 * sets the time, like the manufacturer documents command 51 (docs/win207-protocol.md).
 * @param now the time of day in milliseconds since 1970
 * @returns the eight argument bytes
 */
export function clockArgsOf(now: number): readonly number[] {
  const date = new Date(now);
  const year = date.getFullYear();
  return [
    year >> 8,
    year & 0xff,
    date.getMonth() + 1,
    date.getDate(),
    date.getHours(),
    date.getMinutes(),
    date.getSeconds(),
    2,
  ];
}

/**
 * Pack a number.
 * @param value the number
 * @returns its four bytes, the highest first
 */
function u32(value: number): number[] {
  return [value >>> 24, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
}
