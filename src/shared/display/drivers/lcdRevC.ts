// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2021 Matthieu Houdebine (mathoudebine) and contributors (turing-smart-screen-python, the original)
// Copyright (C) 2026 Leonard Flake (TypeScript port and changes)

/**
 * Turing Smart Screen 2.1", 2.8", 5" and 8.8" serial protocol (revision C), a port of library/lcd/lcd_comm_rev_c.py.
 * Everything goes out in blocks of 250 bytes, and the panel answers with 1024 bytes that are read and ignored. A whole
 * picture has its own commands; a changed part is sent row by row, each with its offset in the memory of the panel. The
 * panel does not turn anything: the picture is turned here.
 *
 * Differences from the original: the column of an update on the 8.8" in portrait is counted from the width of the panel
 * (the original takes its height, which moves the update by three rows), and large writes are split up. The original
 * restarts the panel (0x84) at every start; that is left out.
 */

import { Orientation, type DisplaySize, type PanelCapabilities, type SerialWriter } from "../panelDriver";
import { NoAnswerError } from "../serialErrors";
import { replyExcerpt } from "../../diagnostics/replyExcerpt";
import { checkBrightness, PanelBase, type PictureRect } from "./panelBase";
import { turnPixels, turnRect, type QuarterTurns } from "./pixels";

/** The sizes of the panels in portrait. */
export const REV_C_SIZES = {
  round: { width: 480, height: 480 },
  fiveInch: { width: 480, height: 800 },
  bar: { width: 480, height: 1920 },
} as const satisfies Record<string, DisplaySize>;

const Cmd = {
  HELLO: [0x01, 0xef, 0x69, 0, 0, 0, 1, 0, 0, 0, 0xc5, 0xd3],
  // The last four bytes: show nothing at the start, a zero, do not turn, never sleep.
  OPTIONS: [0x7d, 0xef, 0x69, 0, 0, 0, 5, 0, 0, 0, 0x2d, 0, 0, 0, 0],
  TURN_OFF: [0x83, 0xef, 0x69, 0, 0, 0, 1],
  SET_BRIGHTNESS: [0x7b, 0xef, 0x69, 0, 0, 0, 1, 0, 0, 0],
  STOP_VIDEO: [0x79, 0xef, 0x69, 0, 0, 0, 1],
  STOP_MEDIA: [0x96, 0xef, 0x69, 0, 0, 0, 1],
  QUERY_STATUS: [0xcf, 0xef, 0x69, 0, 0, 0, 1],
  BEFORE_PICTURE: [0x86, 0xef, 0x69, 0, 0, 0, 1],
  PICTURE: [0xc8, 0xef, 0x69, 0],
  UPDATE: [0xcc, 0xef, 0x69, 0],
} as const;

/** The byte that fills the block in front of a whole picture. */
const START_PICTURE = 0x2c;
/** Everything is sent in blocks of this size. */
const BLOCK_BYTES = 250;
/** The payload of a picture block; a zero follows. */
const BLOCK_PAYLOAD_BYTES = BLOCK_BYTES - 1;
/** The end of an update. */
const UPDATE_END = [0xef, 0x69] as const;
/** The offset and the length in front of every row of an update. */
const ROW_HEADER_BYTES = 5;
/** The commands and the filled up blocks around an update, for the choice between an update and a whole picture. */
const UPDATE_OVERHEAD_BYTES = 3 * BLOCK_BYTES;
/** One write: a whole number of blocks, small enough to end well before the timeout of a write. */
const WRITE_BYTES = 64 * BLOCK_BYTES;

/** The start of the answer to HELLO, and its length. */
const ID_START = "chs_";
const ID_BYTES = 23;
const HELLO_ATTEMPTS = 5;
/** The sizes the panels name in that answer. */
const KNOWN_MODELS = ["21inch", "5inch", "88inch"] as const;
/** How long the panel gets for an answer; the time limit of the original. */
export const REV_C_ANSWER_WAIT_MS = 1000;
/** The length of every other answer. */
const STATUS_BYTES = 1024;

/** The firmware versions the original takes for real, and the one it assumes otherwise. */
const ROM_RANGE = [80, 100] as const;
const ROM_DEFAULT = 87;
/** Up to this version, and on the 480x480 panels, an update has 3 bytes per pixel instead of 4. */
const ROM_LAST_WITH_BGR = 88;

/** The clockwise quarter turns that bring a picture into the memory of the 5" and the 480x480 panels (landscape). */
const TURNS_LANDSCAPE_PANEL: Readonly<Record<Orientation, QuarterTurns>> = {
  [Orientation.PORTRAIT]: 3,
  [Orientation.REVERSE_PORTRAIT]: 1,
  [Orientation.LANDSCAPE]: 0,
  [Orientation.REVERSE_LANDSCAPE]: 2,
};

/** The same for the 8.8", whose memory is in portrait and upside down. */
const TURNS_BAR_PANEL: Readonly<Record<Orientation, QuarterTurns>> = {
  [Orientation.PORTRAIT]: 2,
  [Orientation.REVERSE_PORTRAIT]: 0,
  [Orientation.LANDSCAPE]: 1,
  [Orientation.REVERSE_LANDSCAPE]: 3,
};

/** The number of the next update. */
export interface UpdateCounter {
  next: number;
}

/** Counts the updates of all connections, like the original: a new connection does not restart the panel. */
const allUpdates: UpdateCounter = { next: 0 };

/** The driver of the revision C panels. */
export class LcdCommRevC extends PanelBase {
  private readonly fixedSize: boolean;
  private rom = ROM_DEFAULT;
  /** Counts the updates; the panel wants to see it rise. */
  private readonly updates: UpdateCounter;

  /**
   * @param port the open serial port
   * @param size the panel in portrait, when it is known; without it the answer to HELLO decides, which cannot tell the
   *   480x480 panels from the 5"
   * @param updates the counter of the updates
   */
  constructor(port: SerialWriter, size?: DisplaySize, updates = allUpdates) {
    super(port, size ?? REV_C_SIZES.fiveInch);
    this.fixedSize = size !== undefined;
    this.updates = updates;
  }

  /**
   * What the panel can do. The 480x480 panels of this protocol are round; the size is known from `initSize()` on.
   * @returns the capabilities
   */
  get capabilities(): PanelCapabilities {
    const { width, height } = this.getPortraitSize();
    return {
      dimming: true,
      reset: false,
      pixelFormat: "rgba",
      partial: true,
      rectOverheadBytes: UPDATE_OVERHEAD_BYTES,
      ...(width === height ? { round: true } : {}),
    };
  }

  /**
   * Ask the panel for its name and firmware version.
   * @returns the size of the panel in portrait
   * @throws NoAnswerError when the panel does not answer
   */
  override async initSize(): Promise<DisplaySize> {
    let reply = "";
    const id = await this.wire.run(() =>
      this.wire.ask({
        data: block(Cmd.HELLO),
        parse: idInAnswer,
        attempts: HELLO_ATTEMPTS,
        waitMs: REV_C_ANSWER_WAIT_MS,
        unanswered: (received) => (reply = replyExcerpt("revC", received)),
      }),
    );
    if (id === null) throw new NoAnswerError(reply);
    const rom = Number(id.split(".")[2]);
    if (!(rom >= ROM_RANGE[0] && rom <= ROM_RANGE[1])) this.notes.push(`unexpected firmware version (${id})`);
    if (!this.fixedSize && !KNOWN_MODELS.some((model) => id.startsWith(`${ID_START}${model}`))) {
      this.notes.push(`unknown panel model (${id})`);
    }
    this.rom = rom >= ROM_RANGE[0] && rom <= ROM_RANGE[1] ? rom : ROM_DEFAULT;
    if (!this.fixedSize) {
      if (id.startsWith(`${ID_START}88inch`)) this.takeSize(REV_C_SIZES.bar);
      if (id.startsWith(`${ID_START}21inch`)) this.takeSize(REV_C_SIZES.round);
    }
    return this.getPortraitSize();
  }

  /**
   * Remember the orientation; the command only sets the options that go with it, the pictures are turned here.
   * @param orientation the target orientation
   * @returns resolves once the command is sent
   */
  setOrientation(orientation: Orientation): Promise<void> {
    return this.wire.command(block(Cmd.OPTIONS), () => this.turnTo(orientation));
  }

  /**
   * Set the backlight.
   * @param level the brightness in percent
   * @returns resolves once the command is sent
   */
  setBrightness(level: number): Promise<void> {
    checkBrightness(level);
    return this.wire.command(block([...Cmd.SET_BRIGHTNESS, Math.floor((level / 100) * 255)]));
  }

  /**
   * Stop what the panel plays on its own, so that it shows our pictures.
   * @returns resolves once the commands are sent
   */
  override screenOn(): Promise<void> {
    return this.wire.run(() => this.stopMedia());
  }

  /**
   * Stop what the panel plays and send it to sleep; opening the port wakes it up again.
   * @returns resolves once the commands are sent
   */
  screenOff(): Promise<void> {
    return this.wire.run(async () => {
      await this.stopMedia();
      await this.wire.write(block(Cmd.TURN_OFF));
    });
  }

  /** Stop the video and the slide show of the panel. */
  private async stopMedia(): Promise<void> {
    await this.wire.write(block(Cmd.STOP_VIDEO));
    await this.request(block(Cmd.STOP_MEDIA));
  }

  /**
   * Send something and let the panel answer; what it says does not matter.
   * @param data the bytes
   * @returns resolves once the answer is there or its time is up
   */
  private request(data: Uint8Array): Promise<void> {
    return this.wire.writeAndRead(data, STATUS_BYTES, REV_C_ANSWER_WAIT_MS, WRITE_BYTES);
  }

  /**
   * Send a rectangle.
   * @param pixels the pixels, RGBA
   * @param rect where they go
   * @returns the bytes sent
   */
  protected async sendRect(pixels: Uint8Array, rect: PictureRect): Promise<number> {
    const bar = this.portrait.height === REV_C_SIZES.bar.height;
    const turns = (bar ? TURNS_BAR_PANEL : TURNS_LANDSCAPE_PANEL)[this.orientation];
    const turned = turnPixels(pixels, rect, 4, turns);
    const whole = rect.width === this.frame.width && rect.height === this.frame.height;
    const messages = whole
      ? this.wholePicture(toBgr(turned, 4))
      : this.update(
          turned,
          turnRect(rect, this.frame, turns),
          bar ? this.portrait.width : this.portrait.height,
        );

    const last = messages.length - 1;
    let sent = 0;
    for (const [i, message] of messages.entries()) {
      // A whole picture is answered; an update is not, only the question after it.
      if (whole && i === last) await this.request(message);
      else await this.wire.writeChunks(message, WRITE_BYTES);
      sent += message.length;
    }
    const query = block(Cmd.QUERY_STATUS);
    await this.request(query);
    return sent + query.length;
  }

  /**
   * The messages of a whole picture.
   * @param bgra the turned picture
   * @returns the messages in their order
   */
  private wholePicture(bgra: Uint8Array): Uint8Array[] {
    const { width, height } = this.portrait;
    // The size in units of 16 pixels at 4 bytes; the second number is the same for all panels.
    const size = [...bytesOf((width * height) / 64, 2), ...bytesOf((width * width) / 64, 2)];
    return [
      block(Cmd.BEFORE_PICTURE),
      new Uint8Array(BLOCK_BYTES).fill(START_PICTURE),
      block([...Cmd.PICTURE, ...size]),
      block(inBlocks(bgra)),
    ];
  }

  /**
   * The messages of an update.
   * @param rgba the turned pixels
   * @param rect where they go in the memory of the panel
   * @param stride the pixels of one row of that memory
   * @returns the messages in their order
   */
  private update(rgba: Uint8Array, rect: PictureRect, stride: number): Uint8Array[] {
    const round = this.portrait.height === this.portrait.width;
    const bytesPerPixel = !round && this.rom > ROM_LAST_WITH_BGR ? 4 : 3;
    const data = toBgr(rgba, bytesPerPixel);
    const rowBytes = rect.width * bytesPerPixel;
    const rows = new Uint8Array(rect.height * (ROW_HEADER_BYTES + rowBytes));
    for (let row = 0; row < rect.height; row++) {
      const at = row * (ROW_HEADER_BYTES + rowBytes);
      rows.set([...bytesOf((rect.y + row) * stride + rect.x, 3), ...bytesOf(rect.width, 2)], at);
      rows.set(data.subarray(row * rowBytes, (row + 1) * rowBytes), at + ROW_HEADER_BYTES);
    }
    // The length counts the rows and the end mark, but not the zeros between the blocks.
    const length = bytesOf(rows.length + UPDATE_END.length, 3);
    const header = [...Cmd.UPDATE, ...length, 0, 0, 0, ...bytesOf(this.updates.next++, 4)];
    const payload = rows.length > BLOCK_BYTES ? inBlocks(rows) : rows;
    const message = new Uint8Array(payload.length + UPDATE_END.length);
    message.set(payload);
    message.set(UPDATE_END, payload.length);
    return [block(header), block(message)];
  }
}

/**
 * Fill a message up with zeros to whole blocks.
 * @param message the message
 * @returns the message, a multiple of 250 bytes long
 */
function block(message: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(Math.ceil(message.length / BLOCK_BYTES) * BLOCK_BYTES);
  out.set(message);
  return out;
}

/**
 * Put a zero between every 249 bytes, so that each block of 250 ends with one.
 * @param data the bytes
 * @returns the bytes with the zeros; none after the last part
 */
function inBlocks(data: Uint8Array): Uint8Array {
  const parts = Math.ceil(data.length / BLOCK_PAYLOAD_BYTES);
  const out = new Uint8Array(data.length + parts - 1);
  for (let part = 0; part < parts; part++) {
    out.set(data.subarray(part * BLOCK_PAYLOAD_BYTES, (part + 1) * BLOCK_PAYLOAD_BYTES), part * BLOCK_BYTES);
  }
  return out;
}

/**
 * Repack RGBA pixels with blue first.
 * @param rgba the pixels; their alpha is ignored
 * @param bytesPerPixel 3, or 4 with an opaque alpha
 * @returns the repacked pixels
 */
function toBgr(rgba: Uint8Array, bytesPerPixel: 3 | 4): Uint8Array {
  const out = new Uint8Array((rgba.length / 4) * bytesPerPixel);
  for (let from = 0, to = 0; from < rgba.length; from += 4, to += bytesPerPixel) {
    out[to] = rgba[from + 2]!;
    out[to + 1] = rgba[from + 1]!;
    out[to + 2] = rgba[from]!;
    if (bytesPerPixel === 4) out[to + 3] = 0xff;
  }
  return out;
}

/**
 * Pack a number.
 * @param value the number
 * @param count how many bytes it gets
 * @returns the bytes, the highest first
 */
function bytesOf(value: number, count: number): number[] {
  return Array.from({ length: count }, (_unused, i) => (value >>> (8 * (count - 1 - i))) & 0xff);
}

/**
 * Find the name of the panel in what it sent.
 * @param received the bytes so far
 * @param timeUp whether nothing more is waited for
 * @returns the name, for example "chs_5inch.dev1_rom1.88"; null while it is not complete
 */
function idInAnswer(received: Uint8Array, timeUp: boolean): string | null {
  const text = String.fromCharCode(...received);
  const start = text.indexOf(ID_START);
  if (start < 0 || (text.length - start < ID_BYTES && !timeUp)) return null;
  const end = text.slice(start, start + ID_BYTES).search(/[^!-~]/);
  return text.slice(start, start + (end < 0 ? ID_BYTES : end));
}
