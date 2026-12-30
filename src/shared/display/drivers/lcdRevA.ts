// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2021 Matthieu Houdebine (mathoudebine) and contributors (turing-smart-screen-python, the original)
// Copyright (C) 2026 Leonard Flake (TypeScript port and changes)

/**
 * Turing Smart Screen revision A serial protocol, also spoken by the UsbPCMonitor panels.
 * Port of library/lcd/lcd_comm.py (base) + library/lcd/lcd_comm_rev_a.py: the commands and the chunk
 * size are the original's; drained writes (D26), the copy of the frame and clear() are not. The display size is a parameter
 * (the 3.5", 320x480, by default) and is read through initSize().
 */

import {
  DEFAULT_CAPABILITIES,
  Orientation,
  sizeIn,
  TURING_3_5_SIZE,
  type DisplaySize,
  type PanelCapabilities,
  type SerialWriter,
} from "../panelDriver";
import { replyExcerpt } from "../../diagnostics/replyExcerpt";
import { checkBrightness, PanelBase, type PictureRect } from "./panelBase";

/**
 * The sizes of the UsbPCMonitor panels by the byte they repeat six times as the answer to HELLO
 * (`SubRevision` in lcd_comm_rev_a.py).
 */
const SIZE_BY_ANSWER: ReadonlyMap<number, DisplaySize> = new Map([
  [1, TURING_3_5_SIZE],
  [2, { width: 480, height: 800 }],
  [3, { width: 600, height: 1024 }],
]);

/** The length of the HELLO command and of its answer. */
const HELLO_BYTES = 6;
/** How often a panel is asked for its size: one that has just been opened may miss the first request. */
const HELLO_ATTEMPTS = 2;
/** How long each request waits for the answer; the official 3.5" never answers. */
export const HELLO_WAIT_MS = 500;

/**
 * Find the answer to HELLO in what the panel sent.
 * @param received the bytes so far
 * @returns the size the panel named, null while there is no complete answer
 */
function sizeInAnswer(received: Uint8Array): DisplaySize | null {
  for (let start = 0; start + HELLO_BYTES <= received.length; start++) {
    const answer = received.slice(start, start + HELLO_BYTES);
    const size = SIZE_BY_ANSWER.get(received[start] as number);
    if (size && answer.every((byte) => byte === received[start])) return size;
  }
  return null;
}

// Command codes from lcd_comm_rev_a.py
export const Cmd = {
  HELLO: 69,
  RESET: 101,
  CLEAR: 102,
  SCREEN_OFF: 108,
  SCREEN_ON: 109,
  SET_BRIGHTNESS: 110,
  SET_ORIENTATION: 121,
  DISPLAY_BITMAP: 197,
} as const;

/** The bytes of the command in front of a rectangle. */
const HEADER_BYTES = 6;

/** The driver of the revision A panels. */
export class LcdCommRevA extends PanelBase {
  readonly capabilities: PanelCapabilities;
  private readonly chunkBytes: number | undefined;

  /**
   * @param port the open serial port
   * @param width the width of the panel in portrait
   * @param height the height of the panel in portrait
   * @param chunkBytes the bytes of one pixel write (default: four rows of the picture, like the original)
   * @param round whether the panel is round; no real Rev A panel is, only simulated displays (D50)
   */
  constructor(
    port: SerialWriter,
    width = TURING_3_5_SIZE.width,
    height = TURING_3_5_SIZE.height,
    chunkBytes?: number,
    round?: true,
  ) {
    super(port, { width, height });
    this.chunkBytes = chunkBytes;
    this.capabilities = round ? { ...DEFAULT_CAPABILITIES, round } : DEFAULT_CAPABILITIES;
  }

  /**
   * Find out how big the panel is. This is the "ask the screen for its model" step of the Python original
   * (`_hello()`, command 69); the app takes the size of the display from here and from nowhere else. The
   * UsbPCMonitor panels name their size. The official Turing 3.5" never answers; the size the driver was built
   * with, the 3.5" by default, then stays. Without a way to listen nothing is sent.
   * @returns the size of the panel in portrait
   */
  override async initSize(): Promise<DisplaySize> {
    let reply = "";
    const size = await this.wire.run(() =>
      this.wire.ask({
        data: new Uint8Array(HELLO_BYTES).fill(Cmd.HELLO),
        parse: sizeInAnswer,
        attempts: HELLO_ATTEMPTS,
        waitMs: HELLO_WAIT_MS,
        unanswered: (received) => (reply = replyExcerpt("revA", received)),
      }),
    );
    if (reply !== "") this.notes.push(`unexpected answer to the size request (${reply})`);
    if (size) this.takeSize(size);
    return this.getPortraitSize();
  }

  /**
   * Turn the picture; the panel does it itself.
   * @param orientation the target orientation
   * @returns resolves once the command is sent
   */
  setOrientation(orientation: Orientation): Promise<void> {
    const { width, height } = sizeIn(this.portrait, orientation);
    // 16-byte SET_ORIENTATION command (see LcdCommRevA.SetOrientation)
    const command = new Uint8Array(16);
    command[5] = Cmd.SET_ORIENTATION;
    command[6] = orientation + 100;
    command[7] = width >> 8;
    command[8] = width & 255;
    command[9] = height >> 8;
    command[10] = height & 255;
    return this.wire.command(command, () => this.turnTo(orientation));
  }

  /**
   * Set the backlight.
   * @param level the brightness in percent
   * @returns resolves once the command is sent
   */
  setBrightness(level: number): Promise<void> {
    checkBrightness(level);
    // Display scales 0 (brightest)..255 (darkest). Rounded, where the original cuts off: one step apart at some levels.
    return this.wire.command(header(Math.round(255 - (level / 100) * 255), 0, 0, 0, Cmd.SET_BRIGHTNESS));
  }

  /** @returns resolves once the command is sent */
  override screenOn(): Promise<void> {
    return this.wire.command(header(0, 0, 0, 0, Cmd.SCREEN_ON));
  }

  /** @returns resolves once the command is sent */
  screenOff(): Promise<void> {
    return this.wire.command(header(0, 0, 0, 0, Cmd.SCREEN_OFF));
  }

  /**
   * Reboot the panel. The Python original additionally closes and reopens the serial port and sleeps 5 s so the panel
   * can power-cycle; here the callers wait and open the port again before they send anything else.
   * @returns resolves once the command is sent
   */
  override reset(): Promise<void> {
    return this.wire.command(header(0, 0, 0, 0, Cmd.RESET));
  }

  /**
   * Clear the panel. The Python original only honours CLEAR in PORTRAIT (panel quirk), so we force PORTRAIT, clear, then
   * restore the caller's orientation. Deviation from the Python port: it restores to PORTRAIT unconditionally, which would
   * flip a landscape layout back.
   * @returns resolves once the orientation is restored
   */
  async clear(): Promise<void> {
    const previousOrientation = this.orientation;
    await this.setOrientation(Orientation.PORTRAIT);
    await this.wire.command(header(0, 0, 0, 0, Cmd.CLEAR));
    if (previousOrientation !== Orientation.PORTRAIT) await this.setOrientation(previousOrientation);
  }

  /**
   * Send a rectangle (D26): the header and the pixel chunks are written one after another; in drain mode each is its own
   * USB transfer, because the panel garbles merged ones. There is no wait after the last chunk: the hardware test showed
   * that none is needed beyond the drain.
   * @param pixels the pixels, RGB565 little-endian
   * @param rect where they go
   * @returns the bytes sent
   */
  protected async sendRect(pixels: Uint8Array, rect: PictureRect): Promise<number> {
    const { x, y, width, height } = rect;
    await this.wire.write(header(x, y, x + width - 1, y + height - 1, Cmd.DISPLAY_BITMAP));
    await this.wire.writeChunks(pixels, this.chunkBytes ?? this.frame.width * 8);
    return HEADER_BYTES + pixels.length;
  }
}

/**
 * Build a 6-byte command: four coordinates of 10 bits each and the code.
 * @param x left edge
 * @param y top edge
 * @param ex right edge, inclusive
 * @param ey bottom edge, inclusive
 * @param cmd the code from Cmd
 * @returns the packed command
 */
function header(x: number, y: number, ex: number, ey: number, cmd: number): Uint8Array {
  return Uint8Array.of(
    x >> 2,
    ((x & 3) << 6) + (y >> 4),
    ((y & 15) << 4) + (ex >> 6),
    ((ex & 63) << 2) + (ey >> 8),
    ey & 255,
    cmd,
  );
}
