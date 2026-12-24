// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2021 Matthieu Houdebine (mathoudebine) and contributors (turing-smart-screen-python, the original)
// Copyright (C) 2026 Leonard Flake (TypeScript port and changes)

/**
 * Kipye Qiye Smart Display 3.5" serial protocol (revision D), a port of library/lcd/lcd_comm_rev_d.py: short ASCII-like
 * commands, and pictures in 64-byte packets that each start with "P". The panel only knows portrait and reverse
 * portrait; the landscape orientations are turned here. It has no reset and no way to switch the screen off but the
 * brightness.
 */

import { Orientation, TURING_3_5_SIZE, isPortrait } from "../panelDriver";
import type { PanelCapabilities, SerialWriter } from "../panelDriver";
import { checkBrightness, PanelBase, type PictureRect } from "./panelBase";
import { toBigEndian565, turnPixels, turnRect } from "./pixels";

/** The commands of the original, with their fixed bytes. */
const Cmd = {
  PORTRAIT: [67, 72, 0, 0],
  REVERSE_PORTRAIT: [67, 71, 0, 0],
  SET_BRIGHTNESS: [67, 67],
  BLOCK_WRITE: [67, 65],
  START_PICTURE: [68, 0, 0, 0],
  END_PICTURE: [65, 0, 0, 0],
} as const;

/** The first byte of every packet of a picture. */
const PICTURE_PACKET = 0x50;
/** The pixel bytes of a packet: with the first byte it fills one USB packet. */
const PACKET_PIXEL_BYTES = 63;
/** The packets of one write. The original writes each on its own; on the wire that is the same, as they fill USB packets. */
const PACKETS_PER_WRITE = 64;
/** The commands around the pixels of a rectangle. */
const RECT_COMMAND_BYTES = 18;

/** The driver of the revision D panel. */
export class LcdCommRevD extends PanelBase {
  readonly capabilities: PanelCapabilities = {
    dimming: true,
    reset: false,
    pixelFormat: "rgb565",
    partial: true,
    rectOverheadBytes: RECT_COMMAND_BYTES,
  };

  /** @param port the open serial port */
  constructor(port: SerialWriter) {
    super(port, TURING_3_5_SIZE);
  }

  /**
   * Turn the picture: by 180 degrees in the panel, by a quarter when the pictures are sent.
   * @param orientation the target orientation
   * @returns resolves once the command is sent
   */
  setOrientation(orientation: Orientation): Promise<void> {
    const reverse =
      orientation === Orientation.REVERSE_PORTRAIT || orientation === Orientation.REVERSE_LANDSCAPE;
    const command = Uint8Array.from(reverse ? Cmd.REVERSE_PORTRAIT : Cmd.PORTRAIT);
    return this.wire.command(command, () => this.turnTo(orientation));
  }

  /**
   * Set the backlight. The command goes out twice: the original found that the panel sometimes misses it.
   * @param level the brightness in percent
   */
  async setBrightness(level: number): Promise<void> {
    checkBrightness(level);
    const command = Uint8Array.from([...Cmd.SET_BRIGHTNESS, ...u16(Math.round(level * 5))]);
    await this.wire.command(command);
    await this.wire.command(command);
  }

  /** @returns resolves once the backlight is off */
  screenOff(): Promise<void> {
    return this.setBrightness(0);
  }

  /**
   * Send a rectangle.
   * @param pixels the pixels, RGB565 little-endian; changed here
   * @param rect where they go
   * @returns the bytes sent
   */
  protected async sendRect(pixels: Uint8Array, rect: PictureRect): Promise<number> {
    const turns = isPortrait(this.orientation) ? 0 : 1;
    const data = toBigEndian565(turnPixels(pixels, rect, 2, turns));
    const { x, y, width, height } = turnRect(rect, this.frame, turns);
    const area = [x, x + width - 1, y, y + height - 1].flatMap(u16);
    await this.wire.write(Uint8Array.from([...Cmd.BLOCK_WRITE, ...area]));
    await this.wire.write(Uint8Array.from(Cmd.START_PICTURE));
    const packets = picturePackets(data);
    await this.wire.writeChunks(packets, PACKETS_PER_WRITE * (PACKET_PIXEL_BYTES + 1));
    await this.wire.write(Uint8Array.from(Cmd.END_PICTURE));
    return RECT_COMMAND_BYTES + packets.length;
  }
}

/**
 * Split a picture into packets.
 * @param pixels the pixels
 * @returns the packets, one after another
 */
function picturePackets(pixels: Uint8Array): Uint8Array {
  const count = Math.ceil(pixels.length / PACKET_PIXEL_BYTES);
  const out = new Uint8Array(pixels.length + count);
  for (let i = 0; i < count; i++) {
    const start = i * PACKET_PIXEL_BYTES;
    out[start + i] = PICTURE_PACKET;
    out.set(pixels.subarray(start, start + PACKET_PIXEL_BYTES), start + i + 1);
  }
  return out;
}

/**
 * Pack a number.
 * @param value a number below 65536
 * @returns its two bytes, the high one first
 */
function u16(value: number): number[] {
  return [value >> 8, value & 0xff];
}
