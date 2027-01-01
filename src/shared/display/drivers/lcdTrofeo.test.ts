import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeJpeg } from "../../../testContracts/jpegDecoder";
import { FakeTrofeo, trofeoReply, type FakeTrofeoOptions } from "../../../testContracts/fakeTrofeo";
import { HandshakeGate } from "../handshakeGate";
import { Orientation } from "../panelDriver";
import { idleResend, SendLoop } from "../sendLoop";
import { FatalSerialError, NoAnswerError, UnrecognisedDisplayError } from "../serialErrors";
import { TROFEO_KEY } from "../usb/trofeo";
import { WebHidLink } from "../usb/webHidLink";
import { LcdTrofeo, TROFEO_LISTEN_MS, TROFEO_RESEND_MS } from "./lcdTrofeo";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/**
 * A driver on a panel.
 * @param options how the panel behaves
 * @param gate the memory of the handshakes
 * @param panel the panel
 * @returns the driver, its link and the panel
 */
async function setup(
  options: FakeTrofeoOptions = {},
  gate = new HandshakeGate(),
  panel = new FakeTrofeo(options),
) {
  const link = await WebHidLink.open(panel.hid());
  return { driver: new LcdTrofeo(link, gate), link, panel, gate };
}

/**
 * Run the timers until an operation has ended.
 * @param operation the operation
 * @returns its result, or the error it failed with
 */
async function settle<T>(operation: Promise<T>): Promise<T | Error> {
  const result = operation.catch((error: Error) => error);
  await vi.runAllTimersAsync();
  return result;
}

/**
 * A picture of one grey value.
 * @param driver the driver
 * @param value the grey
 * @returns RGBA of the size of its current orientation
 */
const grey = (driver: LcdTrofeo, value = 200) =>
  new Uint8Array(driver.getWidth() * driver.getHeight() * 4).fill(value);

/**
 * The size and the middle pixel of a picture the panel got.
 * @param panel the panel
 * @returns both, of the last picture
 */
function shown(panel: FakeTrofeo) {
  const { width, height, luma } = decodeJpeg(panel.frames.at(-1)!.jpeg);
  return { width, height, value: Math.round(luma[(height >> 1) * width + (width >> 1)]!) };
}

describe("the handshake of the Trofeo Vision", () => {
  it("counts a greeting that is out as failed, until it is answered", async () => {
    let saved: string | null = null;
    const store = { load: () => saved, save: (text: string) => void (saved = text) };
    const { driver, panel } = await setup({ deafFor: 1 }, new HandshakeGate(store));
    const size = driver.initSize();
    await vi.advanceTimersByTimeAsync(TROFEO_LISTEN_MS + 100);
    expect(panel.greetings).toBe(1);
    // What a page that is loaded now would see.
    expect(new HandshakeGate(store).isBlocked(TROFEO_KEY)).toBe(true);
    await settle(size);
    expect(new HandshakeGate(store).isBlocked(TROFEO_KEY)).toBe(false);
  });

  it("greets no further when the answer has the magic bytes and is no full reply", async () => {
    const { driver, panel, gate } = await setup({ deafFor: 99 });
    const size = driver.initSize();
    await vi.advanceTimersByTimeAsync(TROFEO_LISTEN_MS + 100);
    panel.say(trofeoReply().subarray(0, 8));
    expect(await settle(size)).toBeInstanceOf(UnrecognisedDisplayError);
    expect(panel.greetings).toBe(1);
    expect(gate.isBlocked(TROFEO_KEY)).toBe(true);
  });

  it("goes on greeting a panel that answered before, whatever half reply comes", async () => {
    const gate = new HandshakeGate();
    gate.succeeded(TROFEO_KEY);
    const { driver, panel } = await setup({ deafFor: 99 }, gate);
    const size = driver.initSize();
    await vi.advanceTimersByTimeAsync(100);
    panel.say(trofeoReply().subarray(0, 8));
    expect(await settle(size)).toBeInstanceOf(NoAnswerError);
    expect(panel.greetings).toBe(3);
  });

  it("listens first and sends nothing until then", async () => {
    const { driver, panel, gate } = await setup();
    const size = driver.initSize();
    await vi.advanceTimersByTimeAsync(TROFEO_LISTEN_MS - 1);
    expect(panel.blocks).toBe(0);
    expect(await settle(size)).toEqual({ width: 480, height: 1280 });
    expect(panel.greetings).toBe(1);
    expect(gate.hasSucceeded(TROFEO_KEY)).toBe(true);
    expect(driver.notes).toEqual([]);
  });

  it("takes a reply that comes by itself, and sends nothing", async () => {
    const { driver, panel } = await setup();
    const size = driver.initSize();
    await vi.advanceTimersByTimeAsync(100);
    panel.say(new Uint8Array(8));
    panel.say(trofeoReply());
    expect(await settle(size)).toEqual({ width: 480, height: 1280 });
    expect(panel.blocks).toBe(0);
  });

  it.each([
    ["another panel code", trofeoReply(58)],
    ["magic bytes without a full reply", trofeoReply().subarray(0, 8)],
  ])("never sends anything to a panel that reports %s", async (_name, report) => {
    const { driver, panel, gate } = await setup();
    const size = driver.initSize();
    await vi.advanceTimersByTimeAsync(100);
    panel.say(report);
    expect(await settle(size)).toBeInstanceOf(UnrecognisedDisplayError);
    expect(panel.blocks).toBe(0);
    expect(gate.isBlocked(TROFEO_KEY)).toBe(true);
  });

  it("asks again when the first greetings are not answered, also a slow panel", async () => {
    for (const options of [{ deafFor: 2 }, { delayMs: 4900 }]) {
      const { driver, panel } = await setup(options);
      expect(await settle(driver.initSize())).toEqual({ width: 480, height: 1280 });
      expect(panel.greetings).toBe("deafFor" in options ? 3 : 1);
    }
  });

  it("sends three greetings and then none, also after the panel is enumerated again", async () => {
    const { driver, panel, gate } = await setup({ deafFor: 99 });
    expect(await settle(driver.initSize())).toBeInstanceOf(UnrecognisedDisplayError);
    expect(panel.greetings).toBe(3);
    const again = await setup({}, gate, panel);
    panel.behave({});
    expect(await settle(again.driver.initSize())).toBeInstanceOf(UnrecognisedDisplayError);
    expect(panel.greetings).toBe(3);
    gate.allowAgain();
    const retried = await setup({}, gate, panel);
    expect(await settle(retried.driver.initSize())).toEqual({ width: 480, height: 1280 });
  });

  it("stops at once at another panel code, and names no serial number", async () => {
    const { driver, panel } = await setup({ code: 58 });
    const error = await settle(driver.initSize());
    expect(error).toBeInstanceOf(UnrecognisedDisplayError);
    expect(panel.greetings).toBe(1);
    const excerpt = /answer: ([0-9a-f ]+)\)/.exec((error as Error).message)![1]!;
    expect(excerpt.split(" ")).toHaveLength(16);
  });

  it("greets a panel that restarts on it only once", async () => {
    const { driver, panel, gate } = await setup({ restartsOnGreeting: true });
    expect(await settle(driver.initSize())).toBeInstanceOf(UnrecognisedDisplayError);
    panel.plugIn();
    const again = await setup({}, gate, panel);
    expect(await settle(again.driver.initSize())).toBeInstanceOf(UnrecognisedDisplayError);
    expect(panel.greetings).toBe(1);
  });

  it("fails like any connection after an earlier success, without listening again", async () => {
    const gate = new HandshakeGate();
    const first = await setup({}, gate);
    await settle(first.driver.initSize());
    for (const options of [{ deafFor: 99 }, { code: 58 }, { restartsOnGreeting: true }]) {
      const panel = new FakeTrofeo(options);
      const { driver } = await setup({}, gate, panel);
      const size = driver.initSize();
      await vi.advanceTimersByTimeAsync(0);
      expect(panel.greetings).toBe(1);
      const error = await settle(size);
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(UnrecognisedDisplayError);
      if (!options.restartsOnGreeting) expect(error).toBeInstanceOf(NoAnswerError);
      expect(gate.isBlocked(TROFEO_KEY)).toBe(false);
    }
  });

  it("ends when it is closed while listening, with nothing sent and nothing blocked", async () => {
    const { driver, link, panel, gate } = await setup();
    const size = driver.initSize();
    await vi.advanceTimersByTimeAsync(1000);
    await link.close();
    expect(await settle(size)).toBeInstanceOf(FatalSerialError);
    expect(panel.blocks).toBe(0);
    expect(gate.isBlocked(TROFEO_KEY)).toBe(false);
    await expect(link.write(new Uint8Array(512))).rejects.toBeInstanceOf(FatalSerialError);
  });

  it("sends nothing after it is closed while it waits for the reply", async () => {
    const { driver, link, panel, gate } = await setup({ deafFor: 99 });
    const size = driver.initSize();
    await vi.advanceTimersByTimeAsync(TROFEO_LISTEN_MS + 100);
    await link.close();
    expect(await settle(size)).toBeInstanceOf(FatalSerialError);
    expect(panel.blocks).toBe(1);
    // A greeting went out and was not answered: the next attempt needs the user.
    expect(gate.isBlocked(TROFEO_KEY)).toBe(true);
  });

  it("waits out a read that fails before its time", async () => {
    let reads = 0;
    const link = {
      closed: false,
      write: vi.fn(async () => undefined),
      read: vi.fn(async () => {
        reads++;
        return null;
      }),
    };
    const driver = new LcdTrofeo(link, new HandshakeGate());
    expect(await settle(driver.initSize())).toBeInstanceOf(UnrecognisedDisplayError);
    expect(reads).toBeLessThan(200);
    expect(link.write).toHaveBeenCalledTimes(3);
  });

  it("knows variant 2 and notes nothing for it", async () => {
    const { driver } = await setup({ variant: 2 });
    await settle(driver.initSize());
    expect(driver.notes).toEqual([]);
  });

  it("names no answer where the panel said nothing", async () => {
    const { driver } = await setup({ deafFor: 99 });
    const error = await settle(driver.initSize());
    expect((error as Error).message).toBe(new UnrecognisedDisplayError().message);
  });

  it("keeps a panel blocked when it is closed after the user tried again while a greeting was out", async () => {
    const { driver, link, gate } = await setup({ deafFor: 99 });
    const size = driver.initSize();
    await vi.advanceTimersByTimeAsync(TROFEO_LISTEN_MS + 100);
    gate.allowAgain();
    await link.close();
    await settle(size);
    expect(gate.isBlocked(TROFEO_KEY)).toBe(true);
  });

  it("ends soon when it is closed while listening", async () => {
    const { driver, link } = await setup();
    let ended = false;
    const size = driver.initSize().catch(() => void (ended = true));
    await vi.advanceTimersByTimeAsync(100);
    await link.close();
    await vi.advanceTimersByTimeAsync(200);
    expect(ended).toBe(true);
    await size;
  });

  it("sends nothing to a connection that is closed already", async () => {
    const gate = new HandshakeGate();
    gate.succeeded(TROFEO_KEY);
    const link = { closed: true, write: vi.fn(async () => undefined), read: vi.fn(async () => null) };
    const driver = new LcdTrofeo(link, gate);
    expect(await settle(driver.initSize())).toBeInstanceOf(FatalSerialError);
    expect(link.write).not.toHaveBeenCalled();
  });

  it("reads at most eight reports for a greeting", async () => {
    const gate = new HandshakeGate();
    gate.succeeded(TROFEO_KEY);
    let reads = 0;
    const link = {
      closed: false,
      write: vi.fn(async () => undefined),
      read: vi.fn(async () => {
        if (++reads > 100) throw new Error("It reads without end.");
        return new Uint8Array(512);
      }),
    };
    expect(await settle(new LcdTrofeo(link, gate).initSize())).toBeInstanceOf(NoAnswerError);
    expect(reads).toBe(3 * 8);
  });

  it("reads again shortly after a read that failed", async () => {
    const gate = new HandshakeGate();
    gate.succeeded(TROFEO_KEY);
    const replies = [null, trofeoReply()];
    const link = { closed: false, write: async () => undefined, read: async () => replies.shift() ?? null };
    let size: unknown;
    const done = new LcdTrofeo(link, gate).initSize().then((named) => void (size = named));
    await vi.advanceTimersByTimeAsync(100);
    expect(size).toEqual({ width: 480, height: 1280 });
    await done;
  });

  it("notes an unknown variant", async () => {
    const { driver } = await setup({ variant: 7 });
    await settle(driver.initSize());
    expect(driver.notes).toHaveLength(1);
  });
});

/**
 * A driver that has greeted its panel.
 * @param options how the panel behaves
 * @returns the driver and the panel
 */
async function ready(options: FakeTrofeoOptions = {}) {
  const made = await setup(options);
  await settle(made.driver.initSize());
  return made;
}

// Every picture is a real JPEG of 1280x480, which is slow with coverage.
describe("the pictures of the Trofeo Vision", { timeout: 60_000 }, () => {
  it("sends the whole picture turned into the panel's 1280x480", async () => {
    const { driver, panel } = await ready();
    await settle(driver.setOrientation(Orientation.LANDSCAPE));
    const bytes = await settle(driver.displayPilImage(grey(driver)));
    expect(bytes).toBeGreaterThan(0);
    expect((bytes as number) % 512).toBe(0);
    expect(shown(panel)).toMatchObject({ width: 1280, height: 480 });
    await settle(driver.setOrientation(Orientation.PORTRAIT));
    await settle(driver.displayPilImage(grey(driver)));
    expect(shown(panel)).toMatchObject({ width: 1280, height: 480 });
  });

  it("turns one quarter further for variant 2", async () => {
    const { driver, panel } = await ready({ variant: 2 });
    await settle(driver.setOrientation(Orientation.LANDSCAPE));
    await settle(driver.displayPilImage(grey(driver)));
    expect(shown(panel)).toMatchObject({ width: 480, height: 1280 });
    await settle(driver.screenOff());
    expect(shown(panel)).toMatchObject({ width: 480, height: 1280, value: 0 });
  });

  // The orientations as for every display that is built in landscape: LANDSCAPE goes out as drawn, the reverse one half
  // turned, PORTRAIT a quarter turn anticlockwise and the reverse one a quarter turn clockwise. Variant 2 is turned one
  // further quarter clockwise. The expected corner is where the top left corner of the drawn picture then lies.
  it.each([
    [1, "LANDSCAPE", "top left"],
    [1, "REVERSE_LANDSCAPE", "bottom right"],
    [1, "PORTRAIT", "bottom left"],
    [1, "REVERSE_PORTRAIT", "top right"],
    [2, "LANDSCAPE", "top right"],
    [2, "REVERSE_LANDSCAPE", "bottom left"],
    [2, "PORTRAIT", "top left"],
    [2, "REVERSE_PORTRAIT", "bottom right"],
  ] as const)(
    "turns the picture of variant %s in %s: the top left corner lands %s",
    async (variant, name, corner) => {
      const { driver, panel } = await ready({ variant });
      await settle(driver.setOrientation(Orientation[name]));
      const picture = grey(driver, 0);
      for (let y = 0; y < 64; y++)
        picture.fill(255, y * driver.getWidth() * 4, (y * driver.getWidth() + 64) * 4);
      await settle(driver.displayPilImage(picture));
      const { width, height, luma } = decodeJpeg(panel.frames.at(-1)!.jpeg);
      expect([width, height]).toEqual(variant === 1 ? [1280, 480] : [480, 1280]);
      const corners = {
        "top left": [32, 32],
        "top right": [width - 32, 32],
        "bottom left": [32, height - 32],
        "bottom right": [width - 32, height - 32],
      } as const;
      for (const [place, [x, y]] of Object.entries(corners)) {
        expect(luma[y * width + x]! > 128, place).toBe(place === corner);
      }
    },
  );

  it("names what the panel can do", async () => {
    const { driver } = await ready();
    expect(driver.capabilities).toMatchObject({ dimming: true, reset: false, partial: false });
  });

  it("sends nothing for a screen that was never off, or a black one without a picture to return to", async () => {
    const { driver, panel } = await ready();
    expect(await settle(driver.resend())).toBeUndefined();
    await settle(driver.screenOff());
    expect(await settle(driver.screenOn())).toBeUndefined();
    expect(panel.frames).toHaveLength(1);
    await settle(driver.displayPilImage(grey(driver)));
    await settle(driver.screenOn());
    expect(panel.frames).toHaveLength(2);
  });

  it("refuses a picture of which only one side is whole", async () => {
    const { driver, panel } = await ready();
    const row = new Uint8Array(driver.getWidth() * 4);
    const column = new Uint8Array(driver.getHeight() * 4);
    expect(await settle(driver.displayPilImage(row, 0, 0, driver.getWidth(), 1))).toBeInstanceOf(Error);
    expect(await settle(driver.displayPilImage(column, 0, 0, 1, driver.getHeight()))).toBeInstanceOf(Error);
    expect(panel.frames).toHaveLength(0);
  });

  it("refuses a part of a picture and a brightness that is none", async () => {
    const { driver } = await ready();
    expect(await settle(driver.displayPilImage(new Uint8Array(4), 0, 0, 1, 1))).toBeInstanceOf(Error);
    expect(() => driver.setBrightness(101)).toThrow();
  });

  it("darkens the pixels, and sends again only when the picture changes", async () => {
    const { driver, panel } = await ready();
    await settle(driver.setBrightness(50));
    expect(panel.frames).toHaveLength(0);
    await settle(driver.displayPilImage(grey(driver)));
    const half = shown(panel).value;
    expect(half).toBeLessThan(200);
    await settle(driver.setBrightness(50));
    expect(panel.frames).toHaveLength(1);
    await settle(driver.setBrightness(100));
    expect(panel.frames).toHaveLength(2);
    expect(shown(panel).value).toBeGreaterThan(half);
    // Black stays black at any brightness.
    await settle(driver.displayPilImage(grey(driver, 0)));
    await settle(driver.setBrightness(60));
    expect(panel.frames).toHaveLength(3);
  });

  it("shows black after screenOff, also in the repeat, until screenOn", async () => {
    const { driver, panel } = await ready();
    await settle(driver.resend());
    await settle(driver.screenOn());
    expect(panel.frames).toHaveLength(0);
    await settle(driver.screenOff());
    expect(shown(panel).value).toBe(0);
    await settle(driver.screenOn());
    await settle(driver.resend());
    expect(panel.frames).toHaveLength(1);
    await settle(driver.displayPilImage(grey(driver)));
    await settle(driver.screenOff());
    await settle(driver.setBrightness(30));
    await settle(driver.resend());
    expect(shown(panel).value).toBe(0);
    await settle(driver.screenOn());
    expect(shown(panel).value).toBeGreaterThan(0);
  });

  it("repeats the picture until the send loop stops, so the panel does not go blank", async () => {
    const { driver, panel } = await ready({ blanksAfterMs: TROFEO_RESEND_MS * 2 });
    const loop = new SendLoop(async (frame) => {
      await driver.displayPilImage(frame);
    }, idleResend(driver));
    loop.submit(grey(driver));
    await vi.advanceTimersByTimeAsync(5000);
    expect(panel.blank).toBe(false);
    expect(panel.frames.length).toBeGreaterThan(5);
    expect(panel.frames.at(-1)!.jpeg).toEqual(panel.frames[0]!.jpeg);
    loop.stop();
    const sent = panel.frames.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(panel.frames).toHaveLength(sent);
    expect(panel.blank).toBe(true);
  });
});
