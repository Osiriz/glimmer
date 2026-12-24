import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakePort } from "../../../testContracts/fakePort";
import { Orientation, sizeIn, type DisplaySize } from "../panelDriver";
import { FatalSerialError } from "../serialErrors";
import { LcdCommRevC, REV_C_SIZES } from "./lcdRevC";

const ascii = (text: string) => new TextEncoder().encode(text);

// What the panel does with the bytes: it keeps a memory of its own size and puts whole pictures and updates into it.
// Only the colours are kept, as numbers 0xRRGGBB.
class Memory extends FakePort {
  readonly pixels: Uint32Array;
  private readonly bytesPerPixel: number;

  constructor(size: DisplaySize, id: string, bytesPerPixel: number) {
    super((data) => (data[0] === 0x01 && data[1] === 0xef ? ascii(id) : new Uint8Array(1024)));
    this.pixels = new Uint32Array(size.width * size.height);
    this.bytesPerPixel = bytesPerPixel;
  }

  // Work off everything that was written since the last call.
  run(): void {
    const data = this.take();
    expect(data.length % 250).toBe(0);
    for (let at = 0; at < data.length;) {
      if (data[at] === 0xc8) {
        const bytes = this.pixels.length * 4;
        this.paint(unblock(data.subarray(at + 250), bytes), 4, 0);
        at += 250 + Math.ceil((bytes + Math.ceil(bytes / 249) - 1) / 250) * 250;
      } else if (data[at] === 0xcc) {
        const length = (data[at + 4]! << 16) | (data[at + 5]! << 8) | data[at + 6]!;
        const total = length + (length - 2 > 250 ? Math.ceil((length - 2) / 249) - 1 : 0);
        const body = data.subarray(at + 250, at + 250 + total);
        expect([...body.subarray(-2)]).toEqual([0xef, 0x69]);
        this.update(length - 2 > 250 ? unblock(body, length - 2) : body.subarray(0, -2));
        at += 250 + Math.ceil(total / 250) * 250;
      } else {
        at += 250;
      }
    }
  }

  private update(rows: Uint8Array): void {
    for (let at = 0; at < rows.length;) {
      const offset = (rows[at]! << 16) | (rows[at + 1]! << 8) | rows[at + 2]!;
      const bytes = ((rows[at + 3]! << 8) | rows[at + 4]!) * this.bytesPerPixel;
      this.paint(rows.subarray(at + 5, at + 5 + bytes), this.bytesPerPixel, offset);
      at += 5 + bytes;
    }
  }

  private paint(bgr: Uint8Array, bytesPerPixel: number, offset: number): void {
    for (let i = 0; i < bgr.length / bytesPerPixel; i++) {
      const at = i * bytesPerPixel;
      this.pixels[offset + i] = (bgr[at + 2]! << 16) | (bgr[at + 1]! << 8) | bgr[at]!;
      if (bytesPerPixel === 4 && bgr[at + 3] !== 255) throw new Error("A pixel is not opaque.");
    }
  }
}

// Take the zeros between the blocks out.
function unblock(data: Uint8Array, length: number): Uint8Array {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) out[i] = data[i + Math.floor(i / 249)]!;
  return out;
}

// A picture in which no two pixels near each other are the same.
function picture({ width, height }: DisplaySize, salt: number): Uint8Array {
  const pixels = Uint32Array.from({ length: width * height }, (_unused, i) => (i * 2654435761 + salt) >>> 0);
  return new Uint8Array(pixels.buffer);
}

function part(frame: Uint8Array, stride: number, x: number, y: number, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (let row = 0; row < h; row++) {
    const from = ((y + row) * stride + x) * 4;
    out.set(frame.subarray(from, from + w * 4), row * w * 4);
  }
  return out;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

async function finish<T>(promise: Promise<T>): Promise<T> {
  promise.catch(() => undefined);
  await vi.runAllTimersAsync();
  return promise;
}

describe("LcdCommRevC", () => {
  it.each([
    ["the 480x480", REV_C_SIZES.round, "chs_5inch.dev1_rom1.90\0", 3],
    ["the 5 inch with old firmware", REV_C_SIZES.fiveInch, "chs_5inch.dev1_rom1.88\0", 3],
    ["the 5 inch with new firmware", REV_C_SIZES.fiveInch, "chs_5inch.dev1_rom1.90\0", 4],
    ["the 8.8 inch", REV_C_SIZES.bar, "chs_88inch.dev1_rom1.90", 4],
  ] as const)(
    "changes a part of %s to exactly what a whole picture would show, in every orientation",
    async (_name, size, id, bytesPerPixel) => {
      for (const orientation of Object.values(Orientation)) {
        const partial = new Memory(size, id, bytesPerPixel);
        const whole = new Memory(size, id, bytesPerPixel);
        const frame = sizeIn(size, orientation);
        const [before, after] = [picture(frame, 1), picture(frame, 1)];
        const rect = [24, 40, 56, 9] as const;
        const changed = part(picture(frame, 99), frame.width, ...rect);
        for (let row = 0; row < rect[3]; row++) {
          const from = row * rect[2] * 4;
          after.set(
            changed.subarray(from, from + rect[2] * 4),
            ((rect[1] + row) * frame.width + rect[0]) * 4,
          );
        }
        for (const [memory, pictures] of [
          [partial, [[before], [changed, ...rect]]],
          [whole, [[after]]],
        ] as const) {
          const lcd = new LcdCommRevC(memory, size);
          await finish(lcd.initSize());
          await finish(lcd.setOrientation(orientation));
          for (const [pixels, ...where] of pictures) {
            await finish(lcd.displayPilImage(pixels, ...(where as number[])));
          }
          memory.run();
        }
        expect(Buffer.compare(Buffer.from(partial.pixels.buffer), Buffer.from(whole.pixels.buffer))).toBe(0);
      }
    },
  );

  it.each([
    ["chs_88inch.dev1_rom1.90", REV_C_SIZES.bar],
    ["chs_21inch.dev1_rom1.87", REV_C_SIZES.round],
    ["chs_5inch.dev1_rom1.88\0", REV_C_SIZES.fiveInch],
  ])("takes the size from the name %s", async (id, size) => {
    const lcd = new LcdCommRevC(new FakePort(() => ascii(id)));
    expect(await finish(lcd.initSize())).toEqual(size);
  });

  it("trusts a given size more than the name, which is wrong on some panels", async () => {
    const lcd = new LcdCommRevC(new FakePort(() => ascii("chs_5inch.dev1_rom1.88\0")), REV_C_SIZES.round);
    expect(await finish(lcd.initSize())).toEqual(REV_C_SIZES.round);
  });

  it("accepts a name that is shorter than usual once nothing more comes", async () => {
    const lcd = new LcdCommRevC(new FakePort(() => ascii("chs_88inch")));
    expect(await finish(lcd.initSize())).toEqual(REV_C_SIZES.bar);
  });

  it("fails when something answers that is no such panel", async () => {
    const lcd = new LcdCommRevC(new FakePort(() => ascii("login: ")));
    await expect(finish(lcd.initSize())).rejects.toBeInstanceOf(FatalSerialError);
  });

  it("goes on when the panel does not answer to a picture", async () => {
    const port = new FakePort((data) => (data[0] === 0x01 ? ascii("chs_5inch.dev1_rom1.88\0") : null));
    const lcd = new LcdCommRevC(port);
    await finish(lcd.initSize());
    expect(await finish(lcd.displayPilImage(new Uint8Array(4 * 4), 0, 0, 2, 2))).toBe(750);
  });

  it("works on a connection that cannot be listened to, once the size is known", async () => {
    const writes: Uint8Array[] = [];
    const lcd = new LcdCommRevC({ write: async (data) => void writes.push(data) });
    await lcd.screenOn();
    expect(writes.map((write) => write[0])).toEqual([0x79, 0x96]);
  });
});

describe("LcdCommRevC over several connections", () => {
  it.each(["chs_5inch.dev1_rom1.79", "chs_5inch.dev1_rom1.101", "chs_5inch"])(
    "sends three bytes per pixel when the firmware %s is unknown",
    async (id) => {
      const port = new FakePort((data) => (data[0] === 0x01 ? ascii(id) : new Uint8Array(1024)));
      const lcd = new LcdCommRevC(port);
      await finish(lcd.initSize());
      port.take();
      await finish(lcd.displayPilImage(new Uint8Array(16), 0, 0, 2, 2));
      // Two rows of 5 + 2 * 3 bytes and the end mark.
      expect([...updateHeader(port).subarray(4, 7)]).toEqual([0, 0, 24]);
    },
  );

  it("goes on counting the updates after a new connection", async () => {
    const counts: number[] = [];
    for (let connection = 0; connection < 2; connection++) {
      const port = new FakePort(() => new Uint8Array(1024));
      await finish(new LcdCommRevC(port).displayPilImage(new Uint8Array(16), 0, 0, 2, 2));
      counts.push(Buffer.from(updateHeader(port)).readUInt32BE(10));
    }
    expect(counts[1]).toBe(counts[0]! + 1);
  });

  it("finds the name of the panel after any amount of other bytes", async () => {
    const port = new FakePort((data) => (data[0] === 0x01 ? new Uint8Array(200_000) : null));
    const lcd = new LcdCommRevC(port);
    const size = lcd.initSize();
    await vi.advanceTimersByTimeAsync(10);
    port.say(ascii("chs_88inch.dev1_rom1.90"));
    expect(await finish(size)).toEqual(REV_C_SIZES.bar);
  });
});

// The block with the update command among everything that was written.
function updateHeader(port: FakePort): Uint8Array {
  const data = port.take();
  let at = 0;
  while (data[at] !== 0xcc) at += 250;
  return data.subarray(at, at + 250);
}
