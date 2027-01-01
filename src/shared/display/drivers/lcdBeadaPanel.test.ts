import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeBeadaPanel, type FakeBeadaOptions } from "../../../testContracts/fakeBeadaPanel";
import { Orientation } from "../panelDriver";
import { FatalSerialError, NoAnswerError, TransientWriteError } from "../serialErrors";
import { USB_WRITE_TIMEOUT_MS, UsbBulkLink } from "../usb/usbBulkLink";
import { INFO_WAIT_MS, LcdBeadaPanel, STREAM_RESET_MS } from "./lcdBeadaPanel";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

// Let the time run until something is done.
async function done<T>(promise: Promise<T>): Promise<T> {
  promise.catch(() => undefined);
  await vi.runAllTimersAsync();
  return promise;
}

async function open(panel: FakeBeadaPanel) {
  return new LcdBeadaPanel(await UsbBulkLink.open(panel));
}

// A panel that is ready for pictures.
async function ready(options: FakeBeadaOptions = {}) {
  const panel = new FakeBeadaPanel(options);
  const lcd = await open(panel);
  await done(lcd.initSize());
  return { panel, lcd };
}

// A picture whose pixels are numbered, in the current orientation.
function picture(lcd: LcdBeadaPanel, first = 0): Uint8Array {
  const pixels = Uint16Array.from({ length: lcd.getWidth() * lcd.getHeight() }, (_, i) => i + first);
  return new Uint8Array(pixels.buffer);
}

const pixelsOf = (bytes: Uint8Array) => new Uint16Array(bytes.slice().buffer);

describe("initSize", () => {
  it.each([
    [800, 480, { width: 480, height: 800 }],
    [480, 480, { width: 480, height: 480 }],
    [320, 480, { width: 320, height: 480 }],
  ])("takes the size the panel names (%i×%i)", async (width, height, portrait) => {
    const lcd = await open(new FakeBeadaPanel({ width, height }));
    expect(await done(lcd.initSize())).toEqual(portrait);
    expect(lcd.getPortraitSize()).toEqual(portrait);
    expect([lcd.getWidth(), lcd.getHeight()]).toEqual([portrait.width, portrait.height]);
  });

  it("reads first what the panel still holds, on both connections", async () => {
    const panel = new FakeBeadaPanel({ width: 1280 });
    panel.held[2]!.push(new Uint8Array(20), new FakeBeadaPanel().info());
    panel.held[1]!.push(new Uint8Array(20));
    const lcd = await open(panel);
    expect(await done(lcd.initSize())).toEqual({ width: 480, height: 1280 });
  });

  it("asks again when the panel misses the question, and skips other packets", async () => {
    const panel = new FakeBeadaPanel();
    panel.deafFor = 2;
    const lcd = await open(panel);
    const size = lcd.initSize();
    await vi.advanceTimersByTimeAsync(INFO_WAIT_MS / 2);
    panel.push(2, new Uint8Array(20));
    expect(await done(size)).toEqual({ width: 480, height: 800 });
    expect(panel.deafFor).toBe(0);
  });

  it("is ready for pictures only after the pause the panel needs", async () => {
    const { lcd, panel } = await ready();
    await done(lcd.displayPilImage(picture(lcd)));
    expect(panel.pictures).toHaveLength(1);
    expect(STREAM_RESET_MS).toBeGreaterThanOrEqual(1000);
  });

  it("gives up on a panel that does not answer, also when it only sends something else", async () => {
    const silent = new FakeBeadaPanel();
    silent.deafFor = 3;
    await expect(done((await open(silent)).initSize())).rejects.toBeInstanceOf(NoAnswerError);
    expect(silent.deafFor).toBe(0);

    const babbling = new FakeBeadaPanel();
    babbling.info = () => new Uint8Array(100);
    await expect(done((await open(babbling)).initSize())).rejects.toBeInstanceOf(NoAnswerError);
  });

  it("does not hang on a panel that takes no command", async () => {
    const panel = new FakeBeadaPanel();
    panel.transferOut = () => new Promise(() => undefined);
    const size = expect((await open(panel)).initSize()).rejects.toBeInstanceOf(FatalSerialError);
    await vi.advanceTimersByTimeAsync(USB_WRITE_TIMEOUT_MS + 1000);
    await size;
  });

  it("refuses old firmware, which cannot be asked", async () => {
    const lcd = await open(new FakeBeadaPanel({ statusLink: false }));
    const failure = await done(lcd.initSize()).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(FatalSerialError);
    expect(failure).not.toBeInstanceOf(NoAnswerError);
  });
});

describe("pictures", () => {
  it("starts the stream once, with the size the panel named", async () => {
    const { lcd, panel } = await ready({ width: 854, height: 480 });
    await lcd.setOrientation(Orientation.LANDSCAPE);
    const [first, second] = [picture(lcd), picture(lcd, 5)];
    expect(await done(lcd.displayPilImage(first))).toBe(first.length + 270);
    expect(await done(lcd.displayPilImage(second))).toBe(second.length);
    expect(panel.tags).toEqual([5]);
    expect(panel.format).toBe("video/x-raw, format=RGB16, height=480, width=854, framerate=0/1");
    expect(panel.pictures).toEqual([first, second]);
  });

  // Where the top left and the top right pixel of the picture are on the panel.
  it.each([
    ["landscape", 800, 480, Orientation.LANDSCAPE, 0, 799],
    ["landscape", 800, 480, Orientation.REVERSE_LANDSCAPE, 800 * 480 - 1, 800 * 479],
    ["landscape", 800, 480, Orientation.PORTRAIT, 800 * 479, 0],
    ["landscape", 800, 480, Orientation.REVERSE_PORTRAIT, 799, 800 * 480 - 1],
    ["portrait", 320, 480, Orientation.PORTRAIT, 0, 319],
    ["portrait", 320, 480, Orientation.REVERSE_PORTRAIT, 320 * 480 - 1, 320 * 479],
    ["portrait", 320, 480, Orientation.LANDSCAPE, 320 * 479, 0],
    ["portrait", 320, 480, Orientation.REVERSE_LANDSCAPE, 319, 320 * 480 - 1],
    ["square", 480, 480, Orientation.PORTRAIT, 0, 479],
  ])(
    "turns the picture for a %s panel of %i×%i (orientation %i)",
    async (_name, width, height, orientation, topLeft, topRight) => {
      const { lcd, panel } = await ready({ width, height });
      await lcd.setOrientation(orientation);
      const sent = new Uint16Array(lcd.getWidth() * lcd.getHeight());
      sent[0] = 1;
      sent[lcd.getWidth() - 1] = 2;
      await done(lcd.displayPilImage(new Uint8Array(sent.buffer)));
      const shown = pixelsOf(panel.pictures[0]!);
      expect([shown.indexOf(1), shown.indexOf(2)]).toEqual([topLeft, topRight]);
    },
  );

  it("takes only whole pictures", async () => {
    const { lcd, panel } = await ready();
    await expect(done(lcd.displayPilImage(new Uint8Array(8), 0, 0, 2, 2))).rejects.toThrow(/whole/);
    const row = new Uint8Array(lcd.getWidth() * 2);
    await expect(done(lcd.displayPilImage(row, 0, 0, lcd.getWidth(), 1))).rejects.toThrow(/whole/);
    const column = new Uint8Array(lcd.getHeight() * 2);
    await expect(done(lcd.displayPilImage(column, 0, 0, 1, lcd.getHeight()))).rejects.toThrow(/whole/);
    expect(panel.tags).toEqual([]);
    expect(lcd.capabilities).toMatchObject({
      dimming: true,
      partial: false,
      pixelFormat: "rgb565",
      reset: false,
    });
  });

  it("starts the stream again after a picture that was cut off, so that the next one is not shifted", async () => {
    const { lcd, panel } = await ready();
    const pixels = picture(lcd);
    await done(lcd.displayPilImage(pixels));
    panel.cutAfter = 1000;
    await expect(done(lcd.displayPilImage(pixels))).rejects.toBeInstanceOf(TransientWriteError);
    await done(lcd.displayPilImage(pixels));
    await done(lcd.displayPilImage(pixels));
    expect(panel.tags).toEqual([5, 5]);
    expect(panel.pictures).toHaveLength(3);
    expect(panel.pictures[1]).toEqual(panel.pictures[0]);
    expect(panel.pictures[2]).toEqual(panel.pictures[0]);
  });
});

describe("backlight", () => {
  it.each([
    [{ maxBrightness: 100 }, 60, 60],
    [{ maxBrightness: 80 }, 50, 40],
    [{ maxBrightness: 100 }, 0, 0],
    [{ maxBrightness: 100 }, 10, 10],
    // The old ones are dark below 25.
    [{ panelLinkVersion: 1 }, 10, 25],
    [{ panelLinkVersion: 1 }, 60, 60],
    [{ panelLinkVersion: 1 }, 0, 0],
  ])("sends for %o at %i %% the value %i", async (options, level, value) => {
    const { lcd, panel } = await ready(options);
    await done(lcd.setBrightness(level));
    expect(panel.backlight).toBe(value);
  });

  it("refuses a value that is no percentage", async () => {
    const { lcd } = await ready();
    expect(() => lcd.setBrightness(101)).toThrow();
    expect(() => lcd.setBrightness(-1)).toThrow();
  });
});

describe("screenOff", () => {
  it.each([
    [2, [5, 6, 5]],
    [1, [1, 2, 1]],
  ])("ends the stream, and the next picture starts a new one (Panel-Link %i)", async (version, tags) => {
    const { lcd, panel } = await ready({ panelLinkVersion: version });
    await done(lcd.displayPilImage(picture(lcd)));
    await done(lcd.screenOff());
    expect(panel.backlight).toBe(0);
    await done(lcd.screenOff());
    await done(lcd.displayPilImage(picture(lcd)));
    expect(panel.tags).toEqual(tags);
    expect(panel.pictures).toHaveLength(2);
  });

  it("sends no end where there is no stream, and none into a picture that was cut off", async () => {
    const { lcd, panel } = await ready();
    await done(lcd.screenOff());
    expect(panel.tags).toEqual([]);
    panel.cutAfter = 100;
    await expect(done(lcd.displayPilImage(picture(lcd)))).rejects.toBeInstanceOf(TransientWriteError);
    await done(lcd.screenOff());
    expect(panel.tags).toEqual([5]);
    expect(panel.backlight).toBe(0);
  });
});

describe("LcdBeadaPanel, an unexpected answer", () => {
  it("names the header only", async () => {
    const babbling = new FakeBeadaPanel();
    babbling.info = () => new Uint8Array(100).fill(7);
    const failure = await done((await open(babbling)).initSize()).catch((error: unknown) => error);
    expect((failure as NoAnswerError).reply.split(" ")).toHaveLength(20);
  });
});

describe("LcdBeadaPanel before it has asked the panel", () => {
  it("assumes the most common model", async () => {
    const panel = new FakeBeadaPanel();
    const lcd = await open(panel);
    expect(lcd.getPortraitSize()).toEqual({ width: 480, height: 800 });
    await done(lcd.setBrightness(10));
    expect(panel.backlight).toBe(10);
    await done(lcd.screenOff());
    expect(panel.tags).toEqual([]);
  });
});

/**
 * A panel that always has a packet.
 * @param packet what the connection for questions sends
 * @returns the connections and how often each was read
 */
function chatty(packet: Uint8Array) {
  const reads = { status: 0, pictures: 0 };
  const link = (name: "status" | "pictures", answer: Uint8Array) => ({
    write: async () => undefined,
    read: async () => {
      if (++reads[name] > 100) throw new Error("It reads without end.");
      return answer;
    },
  });
  const status = link("status", packet);
  return { reads, channels: { ...link("pictures", new Uint8Array(1)), channel: () => status } };
}

describe("LcdBeadaPanel, a panel that never stops sending", () => {
  it("throws away at most four waiting packets of each connection", async () => {
    const { reads, channels } = chatty(new FakeBeadaPanel().info());
    await done(new LcdBeadaPanel(channels).initSize());
    // Four before the question, the answer, four after it.
    expect(reads).toEqual({ status: 9, pictures: 8 });
  });

  it("reads at most four packets for each question", async () => {
    const { reads, channels } = chatty(new Uint8Array(100));
    await expect(done(new LcdBeadaPanel(channels).initSize())).rejects.toBeInstanceOf(NoAnswerError);
    expect(reads.status).toBe(4 + 3 * 4);
  });

  it("names no answer where the panel said nothing", async () => {
    const silent = new FakeBeadaPanel();
    silent.deafFor = 3;
    const failure = await done((await open(silent)).initSize()).catch((error: unknown) => error);
    expect((failure as NoAnswerError).reply).toBe("");
  });
});
