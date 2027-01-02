// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2021 Matthieu Houdebine (mathoudebine) and contributors (turing-smart-screen-python, the original)
// Copyright (C) 2026 Leonard Flake (TypeScript port and changes)

/**
 * XuanFang 3.5" revision B and "flagship" serial protocol, a port of library/lcd/lcd_comm_rev_b.py: 10-byte packets that
 * start and end with the command. The panel only turns between portrait and landscape; the two reverse orientations are
 * turned here. It has no reset, no clear and no way to switch the screen off but the brightness. The "flagship" has
 * LEDs on its back, whose colour `SET_LIGHTING` of the original sets.
 */

import { Orientation, TURING_3_5_SIZE, isPortrait, type DisplaySize } from "../panelDriver";
import type { PanelCapabilities, SerialWriter } from "../panelDriver";
import { NoAnswerError } from "../serialErrors";
import { replyExcerpt } from "../../diagnostics/replyExcerpt";
import { checkBrightness, PanelBase, type PictureRect } from "./panelBase";
import { pause } from "./panelTransactions";
import { toBigEndian565, turnRect } from "./pixels";

const Cmd = {
  HELLO: 0xca,
  SET_ORIENTATION: 0xcb,
  DISPLAY_BITMAP: 0xcc,
  SET_LIGHTING: 0xcd,
  SET_BRIGHTNESS: 0xce,
} as const;

/** What the panel is greeted with, and greets back with. */
const HELLO = [...new TextEncoder().encode("HELLO")];
/** The length of every command and of the answer to HELLO. */
const PACKET_BYTES = 10;
/** The byte in front of the variant in the answer. */
const REVISION_MARK = 0x0a;
/** The variants whose backlight has steps (A11 and the "flagship" A12); A01 and A02 only know on and off. */
const DIMMING_VARIANTS: ReadonlySet<number> = new Set([0x11, 0x12]);
/** The variants with LEDs on the back: the "flagship" ones. */
const FLAGSHIP_VARIANTS: ReadonlySet<number> = new Set([0x02, 0x12]);
/** The variants the original knows. */
const KNOWN_VARIANTS: ReadonlySet<number> = new Set([0x01, 0x02, 0x11, 0x12]);
/**
 * How often the panel is asked. Three requests are 30 bytes, which is five commands of a Rev A panel: one that was taken
 * for a Rev B panel (a wrong choice in the settings) is not left in the middle of a command. None of them means anything there.
 */
const HELLO_ATTEMPTS = 3;
/** How long each request waits. */
export const REV_B_HELLO_WAIT_MS = 500;
/** The pause after every rectangle; without it the panel often garbles the next one, says the original. */
export const REV_B_COOLDOWN_MS = 50;
/** What a serial panel takes in one millisecond (D87), to count the pause as bytes. */
const BYTES_PER_MS = 160;

/** The driver of the revision B panels. */
export class LcdCommRevB extends PanelBase {
  private dimming = false;
  private leds = false;
  /** A colour other than black was sent to the LEDs, so `screenOff` has to turn them off. */
  private lit = false;

  /** @param port the open serial port */
  constructor(port: SerialWriter) {
    super(port, TURING_3_5_SIZE);
  }

  /** @returns what the panel can do; whether it dims is known after initSize() */
  get capabilities(): PanelCapabilities {
    return {
      dimming: this.dimming,
      reset: false,
      pixelFormat: "rgb565",
      partial: true,
      rectOverheadBytes: PACKET_BYTES + REV_B_COOLDOWN_MS * BYTES_PER_MS,
      ...(this.leds ? { leds: true as const } : {}),
    };
  }

  /**
   * Greet the panel; it answers with its variant. Without an answer nothing else is sent: what brightness value means
   * "dark" depends on the variant.
   * @returns the size of the panel in portrait
   * @throws NoAnswerError when the panel does not answer
   */
  override async initSize(): Promise<DisplaySize> {
    let reply = "";
    const variant = await this.wire.run(() =>
      this.wire.ask({
        data: packet(Cmd.HELLO, HELLO),
        parse: variantInAnswer,
        attempts: HELLO_ATTEMPTS,
        waitMs: REV_B_HELLO_WAIT_MS,
        unanswered: (received) => (reply = replyExcerpt("revB", received)),
      }),
    );
    if (variant === null) throw new NoAnswerError(reply);
    if (!KNOWN_VARIANTS.has(variant)) {
      this.notes.push(`unknown panel variant 0x${variant.toString(16).padStart(2, "0")}`);
    }
    this.dimming = DIMMING_VARIANTS.has(variant);
    this.leds = FLAGSHIP_VARIANTS.has(variant);
    return this.getPortraitSize();
  }

  /**
   * Turn the picture: portrait or landscape in the panel, the reverse ones when the pictures are sent.
   * @param orientation the target orientation
   * @returns resolves once the command is sent
   */
  setOrientation(orientation: Orientation): Promise<void> {
    const landscape = isPortrait(orientation) ? 0 : 1;
    return this.wire.command(packet(Cmd.SET_ORIENTATION, [landscape]), () => this.turnTo(orientation));
  }

  /**
   * Set the backlight. A panel that cannot dim is off at 0 and at full brightness otherwise.
   * @param level the brightness in percent
   * @returns resolves once the command is sent
   */
  setBrightness(level: number): Promise<void> {
    checkBrightness(level);
    const onOff = level === 0 ? 1 : 0;
    const value = this.dimming ? Math.floor((level / 100) * 255) : onOff;
    return this.wire.command(packet(Cmd.SET_BRIGHTNESS, [value]));
  }

  /**
   * Colour the LEDs on the back; a panel without them is not told anything.
   * @param color red, green and blue, 0 to 255 each
   * @returns resolves once the command is sent
   */
  setLedColor(color: readonly [red: number, green: number, blue: number]): Promise<void> {
    if (!this.leds) return Promise.resolve();
    this.lit = color.some((value) => value > 0);
    return this.wire.command(packet(Cmd.SET_LIGHTING, color));
  }

  /** @returns resolves once the backlight and the LEDs are off */
  async screenOff(): Promise<void> {
    await this.setBrightness(0);
    if (this.lit) await this.setLedColor([0, 0, 0]);
  }

  /**
   * Send a rectangle.
   * @param pixels the pixels, RGB565 little-endian
   * @param rect where they go
   * @returns the bytes sent
   */
  protected async sendRect(pixels: Uint8Array, rect: PictureRect): Promise<number> {
    const reverse =
      this.orientation === Orientation.REVERSE_PORTRAIT || this.orientation === Orientation.REVERSE_LANDSCAPE;
    const { x, y, width, height } = turnRect(rect, this.frame, reverse ? 2 : 0);
    const corners = [x, y, x + width - 1, y + height - 1].flatMap((value) => [value >> 8, value & 0xff]);
    await this.wire.write(packet(Cmd.DISPLAY_BITMAP, corners));
    // Reversing all bytes turns the picture by 180 degrees and makes every pixel big-endian in one go.
    const data = reverse ? pixels.toReversed() : toBigEndian565(pixels);
    await this.wire.writeChunks(data, this.frame.width * 8);
    await pause(REV_B_COOLDOWN_MS);
    return PACKET_BYTES + data.length;
  }
}

/**
 * Build a command.
 * @param cmd the command
 * @param payload up to eight bytes
 * @returns the packet
 */
function packet(cmd: number, payload: readonly number[]): Uint8Array {
  const data = new Uint8Array(PACKET_BYTES);
  data.set(payload, 1);
  data[0] = data[PACKET_BYTES - 1] = cmd;
  return data;
}

/**
 * Find the answer to HELLO in what the panel sent.
 * @param received the bytes so far
 * @returns the variant, null while there is no complete answer
 */
function variantInAnswer(received: Uint8Array): number | null {
  const expected = [Cmd.HELLO, ...HELLO, REVISION_MARK];
  for (let start = 0; start + PACKET_BYTES <= received.length; start++) {
    if (expected.every((byte, i) => received[start + i] === byte)) return received[start + expected.length]!;
  }
  return null;
}
