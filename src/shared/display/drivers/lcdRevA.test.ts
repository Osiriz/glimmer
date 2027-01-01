import { describe, expect, it, vi } from "vitest";
import { Orientation, TURING_3_5_SIZE } from "../panelDriver";
import { HELLO_WAIT_MS, LcdCommRevA, Cmd } from "./lcdRevA";
import type { SerialWriter } from "../panelDriver";

function collectingPort(): { port: SerialWriter; writes: Uint8Array[] } {
  const writes: Uint8Array[] = [];
  const port: SerialWriter = {
    async write(data) {
      writes.push(Uint8Array.from(data));
    },
  };
  return { port, writes };
}

describe("LcdCommRevA", () => {
  it("keeps image transactions contiguous and validates payloads", async () => {
    const { port, writes } = collectingPort();
    const lcd = new LcdCommRevA(port, 4, 2, 4);
    const frame = Uint8Array.from({ length: 16 }, (_, i) => i);
    const expectedFrame = frame.slice();

    const imageTransfer = lcd.displayPilImage(frame, 0, 0, 4, 2);
    frame.fill(0xff); // must not mutate the in-flight transfer's snapshot
    const brightnessTransfer = lcd.setBrightness(50);
    await Promise.all([imageTransfer, brightnessTransfer]);

    expect(writes.map((write) => write.length)).toEqual([6, 4, 4, 4, 4, 6]);
    expect(writes[0]![5]).toBe(Cmd.DISPLAY_BITMAP);
    expect(writes[5]![5]).toBe(Cmd.SET_BRIGHTNESS);
    expect([...writes[1]!, ...writes[2]!, ...writes[3]!, ...writes[4]!]).toEqual([...expectedFrame]);

    const previousWriteCount = writes.length;
    await expect(lcd.displayPilImage(new Uint8Array(14), 0, 0, 4, 2)).rejects.toThrow(
      /payload size mismatch/,
    );
    expect(writes.length).toBe(previousWriteCount);
  });

  it("sends a 6-byte RESET command", async () => {
    const { port, writes } = collectingPort();
    const lcd = new LcdCommRevA(port);
    await lcd.reset();
    const resetCmd = writes[0]!;
    expect(resetCmd.length).toBe(6);
    expect(resetCmd[5]).toBe(Cmd.RESET);
    expect(Array.from(resetCmd.slice(0, 5))).toEqual([0, 0, 0, 0, 0]);
  });

  it("sends SCREEN_ON and SCREEN_OFF commands", async () => {
    const { port, writes } = collectingPort();
    const lcd = new LcdCommRevA(port);
    await lcd.screenOn();
    await lcd.screenOff();
    expect(writes).toHaveLength(2);
    expect(writes[0]![5]).toBe(Cmd.SCREEN_ON);
    expect(writes[1]![5]).toBe(Cmd.SCREEN_OFF);
  });

  it("rejects an image rectangle with negative or zero dimensions", async () => {
    const { port } = collectingPort();
    const lcd = new LcdCommRevA(port, 4, 2);
    const frame = new Uint8Array(8);
    await expect(lcd.displayPilImage(frame, -1, 0, 2, 2)).rejects.toThrow(/Invalid image rectangle/);
    await expect(lcd.displayPilImage(frame, 0, 0, 0, 2)).rejects.toThrow(/Invalid image rectangle/);
  });

  it("rejects an image rectangle that exceeds the display", async () => {
    const { port } = collectingPort();
    const lcd = new LcdCommRevA(port, 4, 2);
    const frame = new Uint8Array(16);
    await expect(lcd.displayPilImage(frame, 2, 0, 4, 2)).rejects.toThrow(/exceeds display/);
    await expect(lcd.displayPilImage(frame, 0, 0, 4, 3)).rejects.toThrow(/exceeds display/);
  });

  it("rejects out-of-range brightness and exposes dimensions", async () => {
    const { port, writes } = collectingPort();
    const lcd = new LcdCommRevA(port, 320, 480);
    expect(() => lcd.setBrightness(-1)).toThrow(/Brightness level must be \[0-100\]/);
    expect(() => lcd.setBrightness(101)).toThrow(/Brightness level must be \[0-100\]/);
    expect(lcd.getWidth()).toBe(320);
    expect(lcd.getHeight()).toBe(480);
    expect(writes).toHaveLength(0);
  });

  it("finishes a bitmap transfer without waiting on a timer (D26: no wait after a transfer)", async () => {
    vi.useFakeTimers();
    try {
      const lcd = new LcdCommRevA(collectingPort().port);
      let done = false;
      void lcd.displayPilImage(new Uint8Array(80 * 72 * 2), 0, 0, 80, 72).then(() => {
        done = true;
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(done).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the transaction queue usable after a failed command", async () => {
    let failWrite = true;
    const writes: Uint8Array[] = [];
    const port: SerialWriter = {
      async write(data) {
        if (failWrite) throw new Error("serial port write failed");
        writes.push(Uint8Array.from(data));
      },
    };
    const lcd = new LcdCommRevA(port);

    // First command fails: the queue must swallow the rejection...
    await expect(lcd.setBrightness(10)).rejects.toThrow("serial port write failed");
    // ...but its promise chain must stay alive: a later command still runs.
    failWrite = false;
    await lcd.screenOn();
    await lcd.screenOff();

    expect(writes.map((w) => w[5])).toEqual([Cmd.SCREEN_ON, Cmd.SCREEN_OFF]);
  });

  it("forces PORTRAIT before CLEAR and restores the orientation", async () => {
    const { port, writes } = collectingPort();
    const lcd = new LcdCommRevA(port);
    await lcd.setOrientation(Orientation.REVERSE_LANDSCAPE);
    const writesBeforeClear = writes.length;
    await lcd.clear();
    const clearWrites = writes.slice(writesBeforeClear);

    expect(clearWrites[0]!.length).toBe(16);
    expect(clearWrites[0]![5]).toBe(Cmd.SET_ORIENTATION);
    expect(clearWrites[0]![6]).toBe(Orientation.PORTRAIT + 100);
    expect(clearWrites[1]![5]).toBe(Cmd.CLEAR);
    expect(clearWrites[1]!.length).toBe(6);
    expect(clearWrites[2]![5]).toBe(Cmd.SET_ORIENTATION);
    expect(clearWrites[2]![6]).toBe(Orientation.REVERSE_LANDSCAPE + 100);
  });

  it("clear from PORTRAIT skips the orientation restore", async () => {
    const { port, writes } = collectingPort();
    const lcd = new LcdCommRevA(port);
    await lcd.setOrientation(Orientation.PORTRAIT);
    const writesBeforeClear = writes.length;
    await lcd.clear();

    const clearWrites = writes.slice(writesBeforeClear);
    // PORTRAIT -> force PORTRAIT + CLEAR; no third restore command.
    expect(clearWrites).toHaveLength(2);
    expect(clearWrites[0]![5]).toBe(Cmd.SET_ORIENTATION);
    expect(clearWrites[0]![6]).toBe(Orientation.PORTRAIT + 100);
    expect(clearWrites[1]![5]).toBe(Cmd.CLEAR);
  });
});

describe("LcdCommRevA drain mode", () => {
  it("drains after the header and after every chunk, in write order", async () => {
    const events: string[] = [];
    const port: SerialWriter = {
      async write(data) {
        events.push(`write ${data.length}`);
      },
      async drain() {
        events.push("drain");
      },
    };
    const lcd = new LcdCommRevA(port, 4, 2, 4);
    expect(lcd.getDrainWrites()).toBe(false);
    lcd.setDrainWrites(true);
    expect(lcd.getDrainWrites()).toBe(true);
    await lcd.displayPilImage(new Uint8Array(16), 0, 0, 4, 2);
    expect(events).toEqual([
      "write 6",
      "drain",
      "write 4",
      "drain",
      "write 4",
      "drain",
      "write 4",
      "drain",
      "write 4",
      "drain",
    ]);

    // Commands are drained too, so a command never shares a USB transfer with a bitmap header.
    events.length = 0;
    await lcd.setBrightness(50);
    expect(events).toEqual(["write 6", "drain"]);

    events.length = 0;
    lcd.setDrainWrites(false);
    expect(lcd.getDrainWrites()).toBe(false);
    await lcd.displayPilImage(new Uint8Array(16), 0, 0, 4, 2);
    expect(events).not.toContain("drain");
  });

  it("refuses drain mode on a transport that cannot drain", () => {
    const lcd = new LcdCommRevA(collectingPort().port);
    expect(() => lcd.setDrainWrites(true)).toThrow();
    expect(lcd.getDrainWrites()).toBe(false);
  });
});

describe("LcdCommRevA orientation", () => {
  it.each([
    { orientation: Orientation.PORTRAIT, width: 320, height: 480 },
    { orientation: Orientation.REVERSE_PORTRAIT, width: 320, height: 480 },
    { orientation: Orientation.LANDSCAPE, width: 480, height: 320 },
    { orientation: Orientation.REVERSE_LANDSCAPE, width: 480, height: 320 },
  ])("sets the size and the command bytes for orientation $orientation", async (expected) => {
    const { port, writes } = collectingPort();
    const lcd = new LcdCommRevA(port);
    await lcd.setOrientation(expected.orientation);
    expect(lcd.getWidth()).toBe(expected.width);
    expect(lcd.getHeight()).toBe(expected.height);
    const command = writes[0]!;
    expect(command[5]).toBe(Cmd.SET_ORIENTATION);
    expect(command[6]).toBe(expected.orientation + 100);
    expect([command[7], command[8]]).toEqual([expected.width >> 8, expected.width & 255]);
    expect([command[9], command[10]]).toEqual([expected.height >> 8, expected.height & 255]);
  });

  it.each([
    { orientation: Orientation.PORTRAIT, width: 600, height: 1024 },
    { orientation: Orientation.REVERSE_PORTRAIT, width: 600, height: 1024 },
    { orientation: Orientation.LANDSCAPE, width: 1024, height: 600 },
    { orientation: Orientation.REVERSE_LANDSCAPE, width: 1024, height: 600 },
  ])("takes the size of a bigger panel for orientation $orientation", async (expected) => {
    const { port, writes } = collectingPort();
    const lcd = new LcdCommRevA(port, 600, 1024);
    await lcd.setOrientation(expected.orientation);
    expect(lcd.getWidth()).toBe(expected.width);
    expect(lcd.getHeight()).toBe(expected.height);
    const command = writes[0]!;
    expect([command[7], command[8]]).toEqual([expected.width >> 8, expected.width & 255]);
    expect([command[9], command[10]]).toEqual([expected.height >> 8, expected.height & 255]);
  });
});

/**
 * A panel that can be listened to.
 * @param answers what it sends after each HELLO, in pieces
 * @returns the port, the number of requests and whether somebody still listens
 */
function answeringPort(answers: readonly (readonly number[])[][]) {
  const seen = { hellos: 0, listening: false };
  let hand: ((data: Uint8Array) => void) | null = null;
  const port: SerialWriter = {
    async write(data) {
      expect([...data]).toEqual([69, 69, 69, 69, 69, 69]);
      for (const piece of answers[seen.hellos++] ?? []) hand?.(new Uint8Array(piece));
    },
    listen(onData) {
      hand = onData;
      seen.listening = true;
      return () => {
        seen.listening = false;
      };
    },
  };
  return { port, seen, send: (data: readonly number[]) => hand?.(new Uint8Array(data)) };
}

describe("LcdCommRevA initSize", () => {
  it("is the 3.5 inch panel unless the driver was built for another size", async () => {
    const { port } = collectingPort();
    expect(await new LcdCommRevA(port).initSize()).toEqual(TURING_3_5_SIZE);
    expect(await new LcdCommRevA(port, 480, 800).initSize()).toEqual({ width: 480, height: 800 });
  });

  it("reports the size in portrait whatever orientation the panel is in", async () => {
    const { port } = collectingPort();
    const lcd = new LcdCommRevA(port);
    await lcd.setOrientation(Orientation.LANDSCAPE);
    expect(await lcd.initSize()).toEqual(TURING_3_5_SIZE);
  });

  it.each([
    { byte: 1, size: TURING_3_5_SIZE },
    { byte: 2, size: { width: 480, height: 800 } },
    { byte: 3, size: { width: 600, height: 1024 } },
  ])("takes the size from the answer $byte", async ({ byte, size }) => {
    const { port, seen } = answeringPort([[Array(6).fill(byte)]]);
    const lcd = new LcdCommRevA(port);
    expect(await lcd.initSize()).toEqual(size);
    expect(lcd.getPortraitSize()).toEqual(size);
    expect([lcd.getWidth(), lcd.getHeight()]).toEqual([size.width, size.height]);
    expect(seen).toEqual({ hellos: 1, listening: false });
  });

  it("puts an answer in pieces together and skips bytes before it", async () => {
    const { port } = answeringPort([
      [
        [9, 1, 2, 2],
        [2, 2],
        [2, 2],
      ],
    ]);
    expect(await new LcdCommRevA(port).initSize()).toEqual({ width: 480, height: 800 });
  });

  it("asks a second time, then takes the size it was built with", async () => {
    vi.useFakeTimers();
    try {
      // Five bytes are no answer, and neither are six of an unknown kind.
      const { port, seen } = answeringPort([[[2, 2, 2, 2, 2]], [[7, 7, 7, 7, 7, 7]]]);
      const asked = new LcdCommRevA(port).initSize();
      await vi.advanceTimersByTimeAsync(HELLO_WAIT_MS - 1);
      expect(seen.hellos).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(seen.hellos).toBe(2);
      await vi.advanceTimersByTimeAsync(HELLO_WAIT_MS);
      expect(await asked).toEqual(TURING_3_5_SIZE);
      expect(seen.listening).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("goes on as soon as the answer arrives, without a second request", async () => {
    vi.useFakeTimers();
    try {
      const { port, seen, send } = answeringPort([]);
      const asked = new LcdCommRevA(port).initSize();
      await vi.advanceTimersByTimeAsync(10);
      send([3, 3, 3, 3, 3, 3]);
      expect(await asked).toEqual({ width: 600, height: 1024 });
      expect(seen.hellos).toBe(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops listening when the request cannot be written", async () => {
    const { port, seen } = answeringPort([]);
    port.write = () => Promise.reject(new Error("gone"));
    await expect(new LcdCommRevA(port).initSize()).rejects.toThrow("gone");
    expect(seen.listening).toBe(false);
  });

  it("sends nothing when the transport cannot listen", async () => {
    const { port, writes } = collectingPort();
    await new LcdCommRevA(port).initSize();
    expect(writes).toHaveLength(0);
  });
});

describe("LcdCommRevA brightness", () => {
  it.each([
    { level: 0, header: [63, 192] },
    { level: 50, header: [32, 0] },
    { level: 100, header: [0, 0] },
  ])("accepts $level % and sends the inverted display scale", async ({ level, header }) => {
    const { port, writes } = collectingPort();
    const lcd = new LcdCommRevA(port);
    await lcd.setBrightness(level);
    expect([writes[0]![0], writes[0]![1]]).toEqual(header);
  });
});

describe("LcdCommRevA image rectangle and chunking", () => {
  it("rejects a negative y and an empty height", async () => {
    const lcd = new LcdCommRevA(collectingPort().port, 4, 2);
    await expect(lcd.displayPilImage(new Uint8Array(8), 0, -1, 2, 1)).rejects.toThrow(
      /Invalid image rectangle/,
    );
    await expect(lcd.displayPilImage(new Uint8Array(0), 0, 0, 2, 0)).rejects.toThrow(
      /Invalid image rectangle/,
    );
  });

  it("packs the rectangle corners into the bitmap header", async () => {
    const { port, writes } = collectingPort();
    const lcd = new LcdCommRevA(port);
    // x 10..109, y 20..319
    await lcd.displayPilImage(new Uint8Array(100 * 300 * 2), 10, 20, 100, 300);
    expect(Array.from(writes[0]!)).toEqual([2, 129, 65, 181, 63, Cmd.DISPLAY_BITMAP]);
  });

  it("cuts the pixels into chunks of eight display widths by default", async () => {
    const { port, writes } = collectingPort();
    const lcd = new LcdCommRevA(port, 4, 5);
    await lcd.displayPilImage(new Uint8Array(40));
    expect(writes.map((write) => write.length)).toEqual([6, 32, 8]);
  });
});

describe("LcdCommRevA pacing", () => {
  it("waits the line time after a command but not after a bitmap", async () => {
    vi.useFakeTimers();
    try {
      const timeouts = vi.spyOn(globalThis, "setTimeout");
      const lcd = new LcdCommRevA(collectingPort().port, 4, 2, 4);
      const delays = (): unknown[] => timeouts.mock.calls.map((call) => call[1]);

      const brightness = lcd.setBrightness(50); // 6 bytes
      await vi.runAllTimersAsync();
      await brightness;
      expect(delays().length).toBe(1);
      expect(delays()[0]).toBeCloseTo((6 * 10 * 1000) / 115200, 6);

      const orientation = lcd.setOrientation(Orientation.PORTRAIT); // 16 bytes
      await vi.runAllTimersAsync();
      await orientation;
      expect(delays().length).toBe(2);
      expect(delays()[1]).toBeCloseTo((16 * 10 * 1000) / 115200, 6);

      const image = lcd.displayPilImage(new Uint8Array(16), 0, 0, 4, 2);
      await vi.runAllTimersAsync();
      await image;
      expect(delays().length).toBe(2);
    } finally {
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });
});

/** Nothing listens yet. */
function ignore(): void {}

describe("LcdCommRevA, what the log is told", () => {
  it("notes an answer to the size request that is no size, and nothing without an answer", async () => {
    vi.useFakeTimers();
    try {
      for (const [answer, notes] of [
        [Uint8Array.of(9, 9, 9, 9, 9, 9), 1],
        [null, 0],
      ] as const) {
        let say: (data: Uint8Array) => void = ignore;
        const lcd = new LcdCommRevA({
          write: async () => {
            if (answer) say(answer);
          },
          listen: (onData) => {
            say = onData;
            return () => undefined;
          },
        });
        const size = lcd.initSize();
        await vi.runAllTimersAsync();
        await size;
        expect(lcd.notes).toHaveLength(notes);
      }
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("LcdCommRevA, an unexpected answer in the log", () => {
  it("shows no more of it than the driver reads", async () => {
    vi.useFakeTimers();
    try {
      let say: (data: Uint8Array) => void = ignore;
      const lcd = new LcdCommRevA({
        write: async () => say(new Uint8Array(30).fill(9)),
        listen: (onData) => {
          say = onData;
          return () => undefined;
        },
      });
      const size = lcd.initSize();
      await vi.runAllTimersAsync();
      await size;
      expect(lcd.notes.join().match(/09/g)).toHaveLength(6);
    } finally {
      vi.useRealTimers();
    }
  });
});
