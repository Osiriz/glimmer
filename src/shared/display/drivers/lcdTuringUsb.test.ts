import { createDecipheriv } from "node:crypto";
import { inflateSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeJpeg } from "../../../testContracts/jpegDecoder";
import { Orientation } from "../panelDriver";
import { TransientWriteError } from "../serialErrors";
import { TURING_USB_MODELS, type TuringUsbModel } from "../usb/turingUsbModels";
import type { UsbLink } from "../usb/usbBulkLink";
import {
  LcdTuringUsb,
  MAX_PICTURE_BYTES,
  PICTURE_REPLY_WAIT_MS,
  REPLY_WAIT_MS,
  TuringUsbCmd,
} from "./lcdTuringUsb";

// A command as the firmware sees it.
interface Received {
  readonly command: number;
  readonly header: Buffer;
  readonly payload: Buffer;
}

// Decrypt the header with OpenSSL (triple DES with three equal keys is DES).
function decode(packet: Uint8Array): Received {
  const key = Buffer.from("slv3tuzx");
  const decipher = createDecipheriv("des-ede3-cbc", Buffer.concat([key, key, key]), key).setAutoPadding(
    false,
  );
  const header = Buffer.concat([decipher.update(packet.subarray(0, 504)), decipher.final()]);
  expect([...packet.subarray(504, 512)]).toEqual([0, 0, 0, 0, 0, 0, 0xa1, 0x1a]);
  expect(header.subarray(2, 4).toString("hex")).toBe("1a6d");
  return { command: header[0]!, header, payload: Buffer.from(packet.subarray(512)) };
}

// A display that answers with the number of the command.
class FakeDisplay implements UsbLink {
  readonly received: Received[] = [];
  readonly replies: (Uint8Array | null)[] = [];
  readonly answers: boolean;

  constructor(answers = true) {
    this.answers = answers;
  }

  async write(data: Uint8Array): Promise<void> {
    const command = decode(data);
    this.received.push(command);
    if (this.answers) this.replies.push(Uint8Array.of(command.command));
  }

  async read(_timeoutMs: number): Promise<Uint8Array | null> {
    return this.replies.shift() ?? null;
  }

  get commands(): number[] {
    return this.received.map(({ command }) => command);
  }
}

const small: TuringUsbModel = { inches: "test", native: { width: 3, height: 5 } };

// The first byte of every pixel of a PNG (red), row by row.
function redOf(png: Buffer, width: number): number[] {
  const start = png.indexOf("IDAT") + 4;
  const rows = inflateSync(png.subarray(start, start + png.readUInt32BE(start - 8)));
  const above = new Uint8Array(width);
  const out: number[] = [];
  for (let y = 0; y < rows.length / (width * 4 + 1); y++) {
    for (let x = 0; x < width; x++) {
      above[x] = above[x]! + rows[y * (width * 4 + 1) + 1 + x * 4]!;
      out.push(above[x]!);
    }
  }
  return out;
}

// A picture whose red channel counts the pixels.
function counted(pixels: number): Uint8Array {
  const out = new Uint8Array(pixels * 4);
  for (let i = 0; i < pixels; i++) out[i * 4] = i;
  return out;
}

// Noise does not compress: the PNG of a big picture is over the limit.
function noise(pixels: number): Uint8Array {
  let seed = 3;
  return Uint8Array.from(
    { length: pixels * 4 },
    () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) >> 16) & 0xff,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  vi.useRealTimers();
});

async function finish<T>(promise: Promise<T>): Promise<T> {
  const running = new Set([promise]);
  const end = () => running.clear();
  promise.then(end, end);
  // The compression streams work outside of the fake timers.
  while (running.size > 0) {
    await vi.advanceTimersByTimeAsync(100);
    await new Promise((resolve) => setImmediate(resolve));
  }
  return promise;
}

describe("LcdTuringUsb", () => {
  it("uses the command numbers of the manufacturer (docs/win207-protocol.md)", () => {
    expect(TuringUsbCmd).toEqual({
      GET_VERSION: 10,
      SET_ORIENTATION: 13,
      SET_BRIGHTNESS: 14,
      STOP_CLOCK: 52,
      SHOW_JPEG: 101,
      SHOW_PNG: 102,
      STOP_LOCAL_VIDEO: 111,
      STOP_SLIDE_SHOW: 114,
      STOP_STREAM: 123,
    });
  });

  it("waits longer for the answer to a picture than to a command", async () => {
    const display = new FakeDisplay();
    const read = vi.spyOn(display, "read");
    const lcd = new LcdTuringUsb(display, small);
    await lcd.setBrightness(50);
    expect(read).toHaveBeenLastCalledWith(REPLY_WAIT_MS);
    await finish(lcd.displayPilImage(counted(15)));
    expect(read).toHaveBeenLastCalledWith(PICTURE_REPLY_WAIT_MS);
    expect(PICTURE_REPLY_WAIT_MS).toBeGreaterThan(REPLY_WAIT_MS);
  });

  it("gives the firmware 50 ms after the orientation", async () => {
    const display = new FakeDisplay();
    const lcd = new LcdTuringUsb(display, small);
    void lcd.setOrientation(Orientation.PORTRAIT);
    void lcd.setBrightness(50);
    await vi.advanceTimersByTimeAsync(49);
    expect(display.received).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(display.received).toHaveLength(2);
  });

  it("waits 100 ms after a PNG that is never answered", async () => {
    const write = vi.fn(async () => undefined);
    const lcd = new LcdTuringUsb(
      { write, read: async () => Uint8Array.of(TuringUsbCmd.SHOW_JPEG) },
      { inches: "test", native: { width: 16, height: 16 }, prefersJpeg: true, silentPng: true },
    );
    const shown = lcd.displayPilImage(new Uint8Array(16 * 16 * 4));
    // The compression stream works outside of the fake timers.
    while (write.mock.calls.length === 0) await new Promise((resolve) => setImmediate(resolve));
    await vi.advanceTimersByTimeAsync(99);
    expect(write).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await shown;
    expect(write).toHaveBeenCalledTimes(2);
  });

  it("knows its size from the model and stops what the display plays on its own", async () => {
    const display = new FakeDisplay();
    const lcd = new LcdTuringUsb(display, TURING_USB_MODELS.get(0x0045)!);
    expect(await lcd.initSize()).toEqual({ width: 768, height: 1024 });
    await lcd.screenOn();
    expect(display.commands).toEqual([
      TuringUsbCmd.GET_VERSION,
      TuringUsbCmd.STOP_STREAM,
      TuringUsbCmd.STOP_LOCAL_VIDEO,
      TuringUsbCmd.STOP_SLIDE_SHOW,
      TuringUsbCmd.STOP_CLOCK,
    ]);
  });

  it("puts the time since the midnight before last into the header", async () => {
    const display = new FakeDisplay();
    const noon = new Date(2026, 4, 10, 12, 0, 0, 7).getTime();
    await new LcdTuringUsb(display, small, () => noon).initSize();
    expect(display.received[0]!.header.readUInt32LE(4)).toBe(36 * 3_600_000 + 7);
  });

  it.each([
    [0x0088, 60, 60],
    [0x0123, 60, 48],
    [0x0123, 100, 80],
  ])("sends the brightness in the range of the model %i: %i %% is %i", async (productId, level, value) => {
    const display = new FakeDisplay();
    const lcd = new LcdTuringUsb(display, TURING_USB_MODELS.get(productId)!);
    await lcd.setBrightness(level);
    await lcd.screenOff();
    expect(display.received.map(({ header }) => header[8])).toEqual([value, 0]);
  });

  it.each([
    ["built in portrait", { width: 3, height: 2 }, false],
    ["built in landscape", { width: 3, height: 2 }, true],
  ])("turns the picture for a panel that is %s", async (_name, { width, height }, landscape) => {
    const model = {
      inches: "test",
      native: landscape ? { width, height } : { width: height, height: width },
    };
    const display = new FakeDisplay();
    const lcd = new LcdTuringUsb(display, model);
    const seen: number[][] = [];
    for (const orientation of [
      Orientation.LANDSCAPE,
      Orientation.REVERSE_LANDSCAPE,
      Orientation.PORTRAIT,
      Orientation.REVERSE_PORTRAIT,
    ]) {
      await finish(lcd.setOrientation(orientation));
      await finish(lcd.displayPilImage(counted(6)));
      seen.push(redOf(display.received.at(-1)!.payload, model.native.width));
    }
    // The firmware is always told not to turn anything itself.
    const turns = display.received.filter(({ command }) => command === TuringUsbCmd.SET_ORIENTATION);
    expect(turns.map(({ header }) => header[8])).toEqual([0, 0, 0, 0]);
    expect(seen).toEqual(
      landscape
        ? [
            [0, 1, 2, 3, 4, 5],
            [5, 4, 3, 2, 1, 0],
            [1, 3, 5, 0, 2, 4],
            [4, 2, 0, 5, 3, 1],
          ]
        : [
            [3, 0, 4, 1, 5, 2],
            [2, 5, 1, 4, 0, 3],
            [5, 4, 3, 2, 1, 0],
            [0, 1, 2, 3, 4, 5],
          ],
    );
  });

  it("sends a PNG with its length and reports the bytes", async () => {
    const display = new FakeDisplay();
    const lcd = new LcdTuringUsb(display, small);
    const sent = await finish(lcd.displayPilImage(counted(15)));
    const [{ command, header, payload }] = display.received as [Received];
    expect(command).toBe(TuringUsbCmd.SHOW_PNG);
    expect(header.readUInt32BE(8)).toBe(payload.length);
    expect(sent).toBe(512 + payload.length);
  });

  it("sends a JPEG when the PNG is too big, after it cleared the PNG that would cover it", async () => {
    const display = new FakeDisplay();
    const native = { width: 720, height: 1280 };
    const lcd = new LcdTuringUsb(display, { inches: "test", native });
    const picture = noise(native.width * native.height);
    await finish(lcd.displayPilImage(picture));
    await finish(lcd.displayPilImage(picture));
    expect(display.commands).toEqual([TuringUsbCmd.SHOW_PNG, TuringUsbCmd.SHOW_JPEG, TuringUsbCmd.SHOW_JPEG]);
    for (const { payload } of display.received) expect(payload.length).toBeLessThanOrEqual(MAX_PICTURE_BYTES);
    expect(new Set(redOf(display.received[0]!.payload, native.width))).toEqual(new Set([0]));

    await finish(lcd.displayPilImage(new Uint8Array(picture.length)));
    await finish(lcd.displayPilImage(picture));
    expect(display.commands.slice(3)).toEqual([
      TuringUsbCmd.SHOW_PNG,
      TuringUsbCmd.SHOW_PNG,
      TuringUsbCmd.SHOW_JPEG,
    ]);
  }, 20_000);

  it("fails without sending anything when no quality is small enough", async () => {
    const display = new FakeDisplay();
    const native = { width: 2400, height: 3200 };
    const lcd = new LcdTuringUsb(display, { inches: "test", native, prefersJpeg: true });
    await expect(finish(lcd.displayPilImage(noise(native.width * native.height)))).rejects.toBeInstanceOf(
      TransientWriteError,
    );
    expect(display.received).toEqual([]);
  }, 20_000);

  it("shows JPEG on a model that prefers it, and does not wait for an answer to the PNG it never gets", async () => {
    const display = new FakeDisplay();
    const native = { width: 32, height: 16 };
    const lcd = new LcdTuringUsb(display, { inches: "test", native, prefersJpeg: true, silentPng: true });
    const read = vi.spyOn(display, "read");
    await finish(lcd.setOrientation(Orientation.LANDSCAPE));
    read.mockClear();
    await finish(lcd.displayPilImage(new Uint8Array(32 * 16 * 4).fill(200)));
    expect(display.commands.slice(1)).toEqual([TuringUsbCmd.SHOW_PNG, TuringUsbCmd.SHOW_JPEG]);
    const { width, height, luma } = decodeJpeg(display.received.at(-1)!.payload);
    expect([width, height]).toEqual([32, 16]);
    expect(Math.abs(luma[0]! - 200)).toBeLessThan(2);
    // One read finds the unexpected reply to the PNG, the next one the reply to the JPEG.
    expect(read.mock.calls.length).toBe(2);
  });

  it("skips empty packets and answers to older commands", async () => {
    const display = new FakeDisplay();
    display.replies.push(new Uint8Array(0), Uint8Array.of(TuringUsbCmd.SHOW_PNG));
    await new LcdTuringUsb(display, small).setBrightness(10);
    expect(display.replies).toEqual([]);
  });

  it("goes on with a firmware that does not answer", async () => {
    const display = new FakeDisplay(false);
    const lcd = new LcdTuringUsb(display, small);
    await lcd.initSize();
    await finish(lcd.displayPilImage(counted(15)));
    expect(display.commands).toEqual([TuringUsbCmd.GET_VERSION, TuringUsbCmd.SHOW_PNG]);
  });

  it("refuses a part of a picture", async () => {
    const lcd = new LcdTuringUsb(new FakeDisplay(), small);
    expect(lcd.capabilities.partial).toBe(false);
    await expect(lcd.displayPilImage(counted(4), 0, 0, 2, 2)).rejects.toThrow(/whole/);
    await expect(lcd.displayPilImage(counted(6), 0, 0, 3, 2)).rejects.toThrow(/whole/);
  });
});
