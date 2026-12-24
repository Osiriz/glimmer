// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2021 Matthieu Houdebine (mathoudebine) and contributors (turing-smart-screen-python, the original)
// Copyright (C) 2026 Leonard Flake (TypeScript port and changes)

/**
 * WeAct Studio Display FS 3.5" serial protocol, a port of library/lcd/lcd_comm_weact_a.py: commands that end with a line
 * feed, numbers with the low byte first. The panel turns the picture itself. It has no reset; what the panel says about
 * its firmware, temperature and humidity is not used.
 */

import { TURING_3_5_SIZE, type Orientation } from "../panelDriver";
import type { PanelCapabilities, SerialWriter } from "../panelDriver";
import { checkBrightness, PanelBase, type PictureRect } from "./panelBase";

const Cmd = {
  SET_ORIENTATION: 0x02,
  SET_BRIGHTNESS: 0x03,
  SET_BITMAP: 0x05,
  SENSOR_REPORT: 0x06,
  FREE: 0x07,
} as const;

/** The last byte of every command. */
const END = 0x0a;
/** How long the panel fades to a new brightness, like the original. */
const FADE_MS = 1000;
/** The bytes of the command in front of a rectangle. */
const BITMAP_COMMAND_BYTES = 10;

/** The driver of the WeAct Studio 3.5" panel. */
export class LcdCommWeAct extends PanelBase {
  readonly capabilities: PanelCapabilities = {
    dimming: true,
    reset: false,
    pixelFormat: "rgb565",
    partial: true,
    rectOverheadBytes: BITMAP_COMMAND_BYTES,
  };

  /** @param port the open serial port */
  constructor(port: SerialWriter) {
    super(port, TURING_3_5_SIZE);
  }

  /**
   * Turn the picture; the panel does it itself and uses the same codes.
   * @param orientation the target orientation
   * @returns resolves once the command is sent
   */
  setOrientation(orientation: Orientation): Promise<void> {
    return this.wire.command(Uint8Array.of(Cmd.SET_ORIENTATION, orientation, END), () =>
      this.turnTo(orientation),
    );
  }

  /**
   * Set the backlight.
   * @param level the brightness in percent
   * @returns resolves once the command is sent
   */
  setBrightness(level: number): Promise<void> {
    checkBrightness(level);
    const value = Math.floor((level / 100) * 255);
    return this.wire.command(Uint8Array.of(Cmd.SET_BRIGHTNESS, value, ...u16(FADE_MS), END));
  }

  /** Turn the backlight and the reports of the sensor off and give the panel back to its own firmware. */
  async screenOff(): Promise<void> {
    await this.setBrightness(0);
    await this.wire.command(Uint8Array.of(Cmd.SENSOR_REPORT, ...u16(0), END));
    await this.wire.command(Uint8Array.of(Cmd.FREE, END));
  }

  /**
   * Send a rectangle.
   * @param pixels the pixels, RGB565 little-endian
   * @param rect where they go
   * @returns the bytes sent
   */
  protected async sendRect(pixels: Uint8Array, rect: PictureRect): Promise<number> {
    const { x, y, width, height } = rect;
    const corners = [x, y, x + width - 1, y + height - 1].flatMap(u16);
    await this.wire.write(Uint8Array.of(Cmd.SET_BITMAP, ...corners, END));
    await this.wire.writeChunks(pixels, this.frame.width * 4);
    return BITMAP_COMMAND_BYTES + pixels.length;
  }
}

/**
 * Pack a number.
 * @param value a number below 65536
 * @returns its two bytes, the low one first
 */
function u16(value: number): number[] {
  return [value & 0xff, value >> 8];
}
