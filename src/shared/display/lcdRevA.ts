// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2021 Matthieu Houdebine (mathoudebine) and contributors (turing-smart-screen-python, the original)
// Copyright (C) 2026 Leonard Flake (TypeScript port and changes)

/**
 * Turing Smart Screen revision A serial protocol.
 * Port of library/lcd/lcd_comm.py (base) + library/lcd/lcd_comm_rev_a.py: the commands and the chunk
 * size are the original's; drained writes (D26), the copy of the frame and clear() are not. The display size is a parameter
 * (the 3.5", 320x480, by default) and is read through initSize().
 *
 * The transport is abstracted behind SerialWriter so it can run over the
 * Web Serial API (renderer) or node-serialport (tests / future headless mode).
 */

export interface SerialWriter {
  write(data: Uint8Array): Promise<void>;
  /** Resolve once everything written so far has been transmitted (optional; used by drain mode). */
  drain?(): Promise<void>;
  /** Hand over what the panel sends until the returned function is called. Absent where nothing can answer. */
  listen?(onData: (data: Uint8Array) => void): () => void;
}

/** Display orientation codes, mirroring lcd_comm_rev_a.py (0..3). */
export const Orientation = {
  PORTRAIT: 0,
  REVERSE_PORTRAIT: 1,
  LANDSCAPE: 2,
  REVERSE_LANDSCAPE: 3,
} as const;

export type Orientation = (typeof Orientation)[keyof typeof Orientation];

/** The size of a display in pixels, as the panel is built: portrait, so the width is the short side. */
export interface DisplaySize {
  readonly width: number;
  readonly height: number;
}

/** The official Turing Smart Screen 3.5" (rev A): 320x480 pixels. */
export const TURING_3_5_SIZE: DisplaySize = { width: 320, height: 480 };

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
function sizeInAnswer(received: readonly number[]): DisplaySize | null {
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

/**
 * Turing Smart Screen rev A serial-command driver.
 *
 * Wraps a SerialWriter transport (Web Serial in the renderer, node-serialport
 * in tests) and queues commands/transfers strictly serially so pixel chunks
 * and commands never interleave on the wire.
 */
export class LcdCommRevA {
  private readonly port: SerialWriter;
  private width: number;
  private height: number;
  /** The size of the panel in portrait; the landscape orientations swap the two. */
  private portraitWidth: number;
  private portraitHeight: number;
  private readonly chunkBytes: number | undefined;
  private orientation: Orientation = Orientation.PORTRAIT;
  private transactionQueue: Promise<void> = Promise.resolve();
  private readonly baudRate = 115200;
  private drainWrites: (() => Promise<void>) | null = null;

  constructor(
    port: SerialWriter,
    width = TURING_3_5_SIZE.width,
    height = TURING_3_5_SIZE.height,
    chunkBytes?: number,
  ) {
    this.port = port;
    this.width = width;
    this.height = height;
    this.portraitWidth = width;
    this.portraitHeight = height;
    this.chunkBytes = chunkBytes;
  }

  /**
   * Find out how big the panel is. This is the "ask the screen for its model" step of the Python original
   * (`_hello()`, command 69); the app takes the size of the display from here and from nowhere else. The
   * UsbPCMonitor panels name their size. The official Turing 3.5" never answers; the size the driver was built
   * with, the 3.5" by default, then stays. Without a way to listen nothing is sent. Call it before the first
   * orientation command.
   * @returns the size of the panel in portrait
   */
  async initSize(): Promise<DisplaySize> {
    const size = await this.askSize();
    if (size) {
      this.portraitWidth = this.width = size.width;
      this.portraitHeight = this.height = size.height;
    }
    return this.getPortraitSize();
  }

  /** @returns the size of the panel in portrait, as far as it is known */
  getPortraitSize(): DisplaySize {
    return { width: this.portraitWidth, height: this.portraitHeight };
  }

  /**
   * Send HELLO and wait for the answer.
   * @returns the size the panel named, null when it did not answer
   */
  private async askSize(): Promise<DisplaySize | null> {
    if (!this.port.listen) return null;
    const received: number[] = [];
    let stopWaiting: (() => void) | null = null;
    const stopListening = this.port.listen((data) => {
      received.push(...data);
      if (sizeInAnswer(received)) stopWaiting?.();
    });
    try {
      for (let attempt = 0; attempt < HELLO_ATTEMPTS && !sizeInAnswer(received); attempt++) {
        await this.enqueueTransaction(() =>
          this.writePaced(new Uint8Array(HELLO_BYTES).fill(Cmd.HELLO), false),
        );
        // The answer may have come while the write was still being drained.
        if (sizeInAnswer(received)) break;
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, HELLO_WAIT_MS);
          stopWaiting = () => {
            clearTimeout(timer);
            resolve();
          };
        });
      }
    } finally {
      stopListening();
    }
    return sizeInAnswer(received);
  }

  /** Drain mode: wait until every write (command, bitmap header, each chunk) has been transmitted before
   *  the next one, like the blocking writes of the Python original, so each write becomes its own USB
   *  transfer. The app always turns it on (D26); off exists for the hardware test's negative control.
   *  @param on whether writes are drained */
  setDrainWrites(on: boolean): void {
    if (!on) {
      this.drainWrites = null;
      return;
    }
    const port = this.port;
    const drain = port.drain;
    if (!drain) throw new Error("The serial transport cannot drain.");
    this.drainWrites = () => drain.call(port);
  }

  /** @returns whether bitmap writes are drained */
  getDrainWrites(): boolean {
    return this.drainWrites !== null;
  }

  /** @returns the current display width in pixels */
  getWidth(): number {
    return this.width;
  }

  /** @returns the current display height in pixels */
  getHeight(): number {
    return this.height;
  }

  /** Apply a display orientation: sets width/height accordingly and sends SET_ORIENTATION.
   *  @param orientation the target orientation (PORTRAIT/REVERSE_PORTRAIT/LANDSCAPE/REVERSE_LANDSCAPE)
   *  @returns a promise that resolves once the orientation command is queued */
  setOrientation(orientation: Orientation): Promise<void> {
    const portrait = orientation === Orientation.PORTRAIT || orientation === Orientation.REVERSE_PORTRAIT;
    const width = portrait ? this.portraitWidth : this.portraitHeight;
    const height = portrait ? this.portraitHeight : this.portraitWidth;

    // 16-byte SET_ORIENTATION command (see LcdCommRevA.SetOrientation)
    const buf = new Uint8Array(16);
    buf[5] = Cmd.SET_ORIENTATION;
    buf[6] = orientation + 100;
    buf[7] = width >> 8;
    buf[8] = width & 255;
    buf[9] = height >> 8;
    buf[10] = height & 255;

    return this.enqueueTransaction(async () => {
      this.orientation = orientation;
      this.width = width;
      this.height = height;
      await this.writePaced(buf, true);
    });
  }

  /** Brightness 0-100.
   *  @param level brightness level in percent, clamped to [0-100]
   *  @returns a promise that resolves once the command is queued */
  setBrightness(level: number): Promise<void> {
    if (level < 0 || level > 100) {
      throw new Error(`Brightness level must be [0-100], got ${level}`);
    }
    // Display scales 0 (brightest)..255 (darkest)
    const levelAbsolute = Math.round(255 - (level / 100) * 255);
    return this.sendCommand(Cmd.SET_BRIGHTNESS, levelAbsolute, 0, 0, 0);
  }

  /** Turn screen on.
   *  @returns a promise that resolves once the command is queued */
  screenOn(): Promise<void> {
    return this.sendCommand(Cmd.SCREEN_ON, 0, 0, 0, 0);
  }

  /** Turn screen off.
   *  @returns a promise that resolves once the command is queued */
  screenOff(): Promise<void> {
    return this.sendCommand(Cmd.SCREEN_OFF, 0, 0, 0, 0);
  }

  /**
   * Hardware reset of the panel (Cmd.RESET).
   *
   * The Python original additionally closes and reopens the serial port and
   * sleeps 5 s so the panel can power-cycle. That reconnect is the
   * ConnectionManager's job in this port; callers must wait >= 5 s and
   * re-open the port before sending further commands.
   * @returns a promise that resolves once the command is queued
   */
  reset(): Promise<void> {
    return this.sendCommand(Cmd.RESET, 0, 0, 0, 0);
  }

  /**
   * Clear the panel (Cmd.CLEAR). The Python original only honours CLEAR in
   * PORTRAIT (panel quirk), so we force PORTRAIT, clear, then restore the
   * caller's orientation. Deviation from the Python port: it restores to
   * PORTRAIT unconditionally, which would flip a landscape layout back.
   * @returns a promise that resolves once the clear and the orientation
   *          restore are queued
   */
  async clear(): Promise<void> {
    const previousOrientation = this.orientation;
    await this.setOrientation(Orientation.PORTRAIT);
    await this.sendCommand(Cmd.CLEAR, 0, 0, 0, 0);
    if (previousOrientation !== Orientation.PORTRAIT) {
      await this.setOrientation(previousOrientation);
    }
  }

  /**
   * Display an RGB565 (little-endian) image at (x, y).
   * Port of LcdCommRevA.DisplayPILImage, scoped to full-frame draws.
   *
   * Transfer model (D26):
   * - The header and the pixel chunks are written one after another; in drain
   *   mode each write is transmitted before the next one starts, so every
   *   write is its own USB transfer (the panel garbles merged transfers).
   * - There is no wait after the last chunk: the drain already waits for the
   *   transmission, and the hardware test showed no wait is needed beyond it.
   *   The transaction queue keeps the next transfer from starting earlier.
   * - Commands (ScreenOn, Brightness, Orientation) wait their line time.
   * @param rgb565 RGB565 little-endian payload, exactly imageWidth*imageHeight*2 bytes
   * @param x left edge of the image rectangle (default 0)
   * @param y top edge of the image rectangle (default 0)
   * @param imageWidth width of the image rectangle (default: display width)
   * @param imageHeight height of the image rectangle (default: display height)
   * @returns a promise that resolves once the transfer is queued
   */
  async displayPilImage(
    rgb565: Uint8Array,
    x = 0,
    y = 0,
    imageWidth = this.width,
    imageHeight = this.height,
  ): Promise<void> {
    if (x < 0 || y < 0 || imageWidth <= 0 || imageHeight <= 0) {
      throw new Error(`Invalid image rectangle: x=${x}, y=${y}, w=${imageWidth}, h=${imageHeight}`);
    }
    if (x + imageWidth > this.width || y + imageHeight > this.height) {
      throw new Error(`Image rectangle exceeds display: x=${x}, y=${y}, w=${imageWidth}, h=${imageHeight}`);
    }
    const expectedBytes = imageWidth * imageHeight * 2;
    if (rgb565.byteLength !== expectedBytes) {
      throw new Error(`RGB565 payload size mismatch: expected ${expectedBytes}, got ${rgb565.byteLength}`);
    }

    // Callers may reuse their conversion buffer for the next frame while this
    // async transfer is running. Snapshot now so one transfer cannot mix
    // pixels from multiple frames.
    const frameData = rgb565.slice();
    const x1 = x + imageWidth - 1;
    const y1 = y + imageHeight - 1;
    const drain = this.drainWrites;

    // Send the command header and all pixel chunks atomically relative to other
    // commands; an LED/brightness command must not be inserted mid-bitmap.
    await this.enqueueTransaction(async () => {
      await this.writePaced(this.coordsHeader(x, y, x1, y1, Cmd.DISPLAY_BITMAP), false);

      // The Python implementation uses display-width*8-byte chunks.
      const chunkSize = this.chunkBytes ?? this.width * 8;
      for (let i = 0; i < frameData.length; i += chunkSize) {
        await this.port.write(frameData.subarray(i, Math.min(i + chunkSize, frameData.length)));
        if (drain) await drain();
      }
    });
  }

  /** Build the 6-byte (x,y,ex,ey,cmd) header used by SendCommand.
   *  @param x start x coordinate
   *  @param y start y coordinate
   *  @param ex end x coordinate
   *  @param ey end y coordinate
   *  @param cmd command code from Cmd
   *  @returns the packed 6-byte header */
  private coordsHeader(x: number, y: number, ex: number, ey: number, cmd: number): Uint8Array {
    const buf = new Uint8Array(6);
    buf[0] = x >> 2;
    buf[1] = ((x & 3) << 6) + (y >> 4);
    buf[2] = ((y & 15) << 4) + (ex >> 6);
    buf[3] = ((ex & 63) << 2) + (ey >> 8);
    buf[4] = ey & 255;
    buf[5] = cmd;
    return buf;
  }

  private sendCommand(cmd: number, x: number, y: number, ex: number, ey: number): Promise<void> {
    const header = this.coordsHeader(x, y, ex, ey, cmd);
    return this.enqueueTransaction(() => this.writePaced(header, true));
  }

  private enqueueTransaction(operation: () => Promise<void>): Promise<void> {
    const result = this.transactionQueue.then(operation);
    this.transactionQueue = result.catch(() => undefined);
    return result;
  }

  private async writePaced(data: Uint8Array, wait: boolean): Promise<void> {
    await this.port.write(data);
    // Drain mode: every command is its own USB transfer, never merged with the next write.
    if (this.drainWrites) await this.drainWrites();
    if (!wait) return;
    const lineTimeMs = (data.byteLength * 10 * 1000) / this.baudRate;
    await new Promise<void>((resolve) => setTimeout(resolve, lineTimeMs));
  }
}
