import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeJpeg } from "../../../testContracts/jpegDecoder";
import type * as JpegModule from "../usb/jpeg";
import {
  FakeTextPanel,
  type FakeTextPanelKind,
  type FakeTextPanelOptions,
} from "../../../testContracts/fakeTextPanel";
import { Orientation } from "../panelDriver";
import { idleResend, SendLoop } from "../sendLoop";
import { NoAnswerError, RefusedError } from "../serialErrors";
import { WebHidLink } from "../usb/webHidLink";
import { frameText, TEXT_PANELS, type TextPanelConfig } from "../usb/textPanels";
import {
  DISCARD_PAUSE_MS,
  DISCARD_REPORTS,
  LcdTextPanel,
  REPLIES_PER_COMMAND,
  REPLY_WAIT_MS,
} from "./lcdTextPanel";

/**
 * A stand-in for the encoder, for tests that send many pictures and do not look at them: real ones make them run for
 * minutes where the encoder is instrumented (mutation run).
 */
const encoder = vi.hoisted(() => ({ standIn: false }));
vi.mock("../usb/jpeg", async (importOriginal) => {
  const real = await importOriginal<typeof JpegModule>();
  return {
    ...real,
    jpegWithinLimit: (...args: Parameters<typeof real.jpegWithinLimit>) =>
      encoder.standIn ? Uint8Array.of(0xff, 0xd8, 0xff, 0xd9) : real.jpegWithinLimit(...args),
  };
});

beforeEach(() => {
  encoder.standIn = false;
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

const KINDS: readonly FakeTextPanelKind[] = ["thermaltake", "coolerMaster", "aigo"];

/** The native picture of each display, in landscape. */
const NATIVE: Readonly<Record<FakeTextPanelKind, { width: number; height: number }>> = {
  thermaltake: { width: 1110, height: 540 },
  coolerMaster: { width: 960, height: 480 },
  aigo: { width: 1920, height: 462 },
};

/** The commands of a start, in their order. */
const START_COMMANDS: Readonly<Record<FakeTextPanelKind, readonly string[]>> = {
  thermaltake: ["POST conn 1", "POST realtimeDisplay 1"],
  coolerMaster: ["POST realtimeDisplay 1"],
  aigo: ["POST power 1", "POST conn 1", "STATE all 1", "POST realtimeDisplay 1"],
};

/** The command whose answer decides whether the display was met. */
const IDENTIFYING: Readonly<Record<FakeTextPanelKind, string>> = {
  thermaltake: "POST conn 1",
  coolerMaster: "POST realtimeDisplay 1",
  aigo: "POST conn 1",
};

/**
 * A driver on a panel of one of the three displays.
 * @param kind which display
 * @param options how the panel behaves
 * @param panel the panel
 * @returns the driver, its link and the panel
 */
async function setup(
  kind: FakeTextPanelKind,
  options: FakeTextPanelOptions = {},
  panel = new FakeTextPanel(kind, options),
) {
  const link = await WebHidLink.open(panel.hid());
  const driver = new LcdTextPanel(TEXT_PANELS[kind], link);
  return { driver, link, panel };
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
 * A driver that has started its panel.
 * @param kind which display
 * @param options how the panel behaves
 * @returns the driver and the panel
 */
async function ready(kind: FakeTextPanelKind, options: FakeTextPanelOptions = {}) {
  const made = await setup(kind, options);
  const result = await settle(made.driver.initSize());
  if (result instanceof Error) throw result;
  return made;
}

/**
 * A picture of one grey value.
 * @param driver the driver
 * @param value the grey
 * @returns RGBA of the size of its current orientation
 */
const grey = (driver: LcdTextPanel, value = 200) =>
  new Uint8Array(driver.getWidth() * driver.getHeight() * 4).fill(value);

/**
 * The size and the middle pixel of a picture the panel got.
 * @param panel the panel
 * @returns both, of the last picture
 */
function shown(panel: FakeTextPanel) {
  const { width, height, luma } = decodeJpeg(panel.frames.at(-1)!.jpeg);
  return { width, height, value: Math.round(luma[(height >> 1) * width + (width >> 1)]!) };
}

describe.each(KINDS)("the start of the %s display", (kind) => {
  const config: TextPanelConfig = TEXT_PANELS[kind];

  it("counts everything beside the picture slice of a report as overhead", async () => {
    const { driver } = await setup(kind);
    expect(driver.capabilities.rectOverheadBytes).toBe(config.reportBytes - 1000);
  });

  it("names the status line of a refusal", async () => {
    const { driver } = await setup(kind, { refuse: IDENTIFYING[kind] });
    expect(((await settle(driver.initSize())) as Error).message).toContain("1 500");
  });

  it("notes nothing about answers that keep to the frame rules", async () => {
    const { driver } = await ready(kind, { answersAnyway: true });
    expect(driver.notes).toEqual([]);
  });

  it("sends exactly the commands of its source, in their order", async () => {
    const { driver, panel } = await setup(kind);
    await settle(driver.initSize());
    expect(panel.sent.map(({ name }) => name)).toEqual(START_COMMANDS[kind]);
  });

  it("names the size of its picture in portrait", async () => {
    const { driver } = await setup(kind);
    expect(await settle(driver.initSize())).toEqual(config.portrait);
  });

  it("fails where its source waits for an answer, and waits where it goes on", async () => {
    const { driver, panel } = await setup(kind, { deafFor: 99 });
    const result = await settle(driver.initSize());
    if (kind === "coolerMaster") {
      // Its source goes on without any answer.
      expect(result).toEqual(config.portrait);
      return;
    }
    expect(result).toBeInstanceOf(NoAnswerError);
    // Nothing more is sent after the answer failed to come: `power` and `conn` at most.
    expect(panel.sent.slice(-1).map(({ name }) => name)).toEqual([IDENTIFYING[kind]]);
    expect(panel.sent.length).toBeLessThanOrEqual(2);
  });

  it("fails at a clear refusal", async () => {
    const { driver, panel } = await setup(kind, { refuse: IDENTIFYING[kind] });
    const error = await settle(driver.initSize());
    expect(error).toBeInstanceOf(RefusedError);
    expect(panel.refused).toEqual([IDENTIFYING[kind]]);
  });

  it("reads an answer that breaks the frame rules of its own protocol", async () => {
    for (const options of [{ liesAboutLength: true }, { liesAboutChecksum: true }]) {
      const { driver } = await setup(kind, options);
      expect(await settle(driver.initSize())).toEqual(config.portrait);
    }
  });

  it("is not disturbed by an answer that is no frame", async () => {
    const { driver } = await setup(kind, { answersGarbage: true });
    const result = await settle(driver.initSize());
    if (kind === "coolerMaster") expect(result).toEqual(config.portrait);
    else expect(result).toBeInstanceOf(NoAnswerError);
  });

  it("takes a broken body for what it is, without failing", async () => {
    const { driver } = await setup(kind, { brokenBody: true });
    expect(await settle(driver.initSize())).toEqual(config.portrait);
  });

  it("starts again after a failed one", async () => {
    const panel = new FakeTextPanel(kind, kind === "coolerMaster" ? {} : { deafFor: 99 });
    const { driver } = await setup(kind, {}, panel);
    if (kind !== "coolerMaster") expect(await settle(driver.initSize())).toBeInstanceOf(NoAnswerError);
    else await settle(driver.initSize());
    panel.behave({});
    const again = await setup(kind, {}, panel);
    expect(await settle(again.driver.initSize())).toEqual(config.portrait);
  });

  it("takes the answer `1 200` of the Cooler Master in report 0x20", async () => {
    if (kind !== "coolerMaster") return;
    const { driver, panel } = await setup(kind, { answersAnyway: true });
    expect(await settle(driver.initSize())).toEqual(config.portrait);
    expect(panel.sent.map(({ name }) => name)).toEqual(["POST realtimeDisplay 1"]);
  });
});

describe("the Thermaltake display", { timeout: 60_000 }, () => {
  it("sends the command texts of its source", async () => {
    const { panel } = await ready("thermaltake");
    expect(panel.sent).toEqual([
      { name: "POST conn 1", seq: 112, body: undefined },
      { name: "POST realtimeDisplay 1", seq: 112, body: '{"enable":true}' },
    ]);
  });

  it("sends the brightness as a command, with the value the caller capped", async () => {
    const { driver, panel } = await ready("thermaltake");
    await settle(driver.setBrightness(60));
    expect(panel.sent.at(-1)).toEqual({ name: "POST brightness 1", seq: 112, body: '{"value":60}' });
  });

  it("does not darken the pixels, because the backlight is set by the command", async () => {
    const { driver, panel } = await ready("thermaltake");
    await settle(driver.setBrightness(50));
    await settle(driver.displayPilImage(grey(driver)));
    expect(shown(panel).value).toBe(200);
  });

  it("is sent nothing when it is closed", async () => {
    const { driver, panel } = await ready("thermaltake");
    await settle(driver.displayPilImage(grey(driver)));
    const frames = panel.frames.length;
    await settle(driver.screenOff());
    expect(panel.frames).toHaveLength(frames);
    // Nothing after the start: the panel falls back to its own screen after about 5 s.
    expect(panel.sent.at(-1)!.name).toBe("POST realtimeDisplay 1");
  });
});

describe("the AIGO display", { timeout: 60_000 }, () => {
  it("sends the command texts of its source, waking it up first", async () => {
    const { panel } = await ready("aigo");
    expect(panel.sent).toEqual([
      { name: "POST power 1", seq: 0, body: '{"event":"resume"}' },
      { name: "POST conn 1", seq: 1, body: undefined },
      { name: "STATE all 1", seq: 2, body: '{"heartbeat":1}' },
      { name: "POST realtimeDisplay 1", seq: 3, body: '{"enable":true}' },
    ]);
  });

  it("ignores whatever `power` answers, and waits for `conn`", async () => {
    const { driver, panel } = await setup("aigo", { deafFor: 1 });
    expect(await settle(driver.initSize())).toEqual(TEXT_PANELS.aigo.portrait);
    expect(panel.sent).toHaveLength(4);
  });

  it("starts also where the screen shows the pictures already", async () => {
    const { driver, panel } = await setup("aigo", { alreadyShowing: true, refuse: "POST realtimeDisplay 1" });
    expect(await settle(driver.initSize())).toEqual(TEXT_PANELS.aigo.portrait);
    expect(panel.refused).toEqual(["POST realtimeDisplay 1"]);
    // Without the word of `conn` the refusal counts.
    const stubborn = await setup("aigo", { refuse: "POST realtimeDisplay 1" });
    expect(await settle(stubborn.driver.initSize())).toBeInstanceOf(RefusedError);
  });

  it("notes a broken answer only once", async () => {
    const { driver } = await setup("aigo", { liesAboutChecksum: true });
    expect(await settle(driver.initSize())).toEqual(TEXT_PANELS.aigo.portrait);
    expect(driver.notes).toEqual(["the answer broke the frame rules of its protocol; it was read anyway"]);
  });

  it("throws the answers of before away first", async () => {
    const panel = new FakeTextPanel("aigo");
    const { driver } = await setup("aigo", {}, panel);
    panel.say(new Uint8Array(1024).fill(0x42));
    panel.say(new Uint8Array(1024));
    expect(await settle(driver.initSize())).toEqual(TEXT_PANELS.aigo.portrait);
  });

  it("is told to show its own screen again when it is closed", async () => {
    const { driver, panel } = await ready("aigo");
    await settle(driver.displayPilImage(grey(driver)));
    await settle(driver.screenOff());
    expect(panel.sent.at(-1)).toEqual({ name: "POST realtimeDisplay 1", seq: 4, body: '{"enable":false}' });
  });

  it("counts a silent `realtimeDisplay` as a failure while the screen does not show the pictures", async () => {
    // `power`, `conn` and the first heartbeat are answered; `realtimeDisplay` is not.
    const { driver } = await setup("aigo", { deafFrom: 4 });
    const error = await settle(driver.initSize());
    expect(error).toBeInstanceOf(NoAnswerError);
  });

  it("sends nothing on a resend before the first picture", async () => {
    const { driver, panel } = await ready("thermaltake");
    await settle(driver.resend());
    expect(panel.frames).toHaveLength(0);
    expect(panel.sent).toHaveLength(2);
  });

  it("does nothing on a screenOn while the screen was never turned off", async () => {
    const { driver, panel } = await ready("coolerMaster");
    await settle(driver.screenOn());
    expect(panel.frames).toHaveLength(0);
    expect(panel.sent).toHaveLength(1);
  });

  it("keeps its link with a heartbeat, pictures or not", async () => {
    const { driver, panel } = await ready("aigo");
    const start = panel.sent.filter(({ name }) => name === "STATE all 1").length;
    await vi.advanceTimersByTimeAsync(4000);
    await settle(driver.resend());
    expect(panel.sent.filter(({ name }) => name === "STATE all 1").length).toBe(start + 1);
  });

  it("sends the heartbeat also while a picture changes every second", async () => {
    encoder.standIn = true;
    const { driver, panel } = await ready("aigo");
    await settle(driver.setOrientation(Orientation.LANDSCAPE));
    for (let second = 0; second < 20; second++) {
      await settle(driver.displayPilImage(grey(driver, second * 10)));
      await vi.advanceTimersByTimeAsync(1000);
    }
    const heartbeats = panel.sent.filter(({ name }) => name === "STATE all 1").length;
    expect(heartbeats).toBeGreaterThanOrEqual(3);
  });

  it(
    "keeps the heartbeat closer than 5 s, with a picture at 0 s and 3 s and silence after",
    { timeout: 60_000 },
    async () => {
      const { driver, panel } = await ready("aigo");
      await settle(driver.setOrientation(Orientation.LANDSCAPE));
      // A picture at 0 s and one at 3 s, then nothing changes: the send loop repeats the heartbeat.
      const loop = new SendLoop(async (frame) => {
        await driver.displayPilImage(frame);
      }, idleResend(driver));
      loop.submit(grey(driver));
      await vi.advanceTimersByTimeAsync(3000);
      loop.submit(grey(driver, 100));
      await vi.advanceTimersByTimeAsync(30_000);
      loop.stop();
      // Only heartbeats count: a picture does not keep the link.
      const received = panel.events.filter(({ name }) => name === "STATE all 1").map(({ at }) => at);
      let largest = 0;
      for (let i = 1; i < received.length; i++) largest = Math.max(largest, received[i]! - received[i - 1]!);
      expect(largest).toBeLessThanOrEqual(5000);
      // The link was kept: heartbeats went out in the silence.
      expect(received.length).toBeGreaterThanOrEqual(5);
    },
  );

  it("does not send a heartbeat again right after one", async () => {
    const { driver, panel } = await ready("aigo");
    const start = panel.sent.filter(({ name }) => name === "STATE all 1").length;
    await settle(driver.displayPilImage(grey(driver)));
    expect(panel.sent.filter(({ name }) => name === "STATE all 1").length).toBe(start);
  });
});

// Every picture is a real JPEG of up to 1920x462, which is slow with coverage (like the tests of the Trofeo).
describe.each(KINDS)("the pictures of the %s display", { timeout: 60_000 }, (kind) => {
  it("sends the whole picture turned into the panel's size", async () => {
    const { driver, panel } = await ready(kind);
    await settle(driver.setOrientation(Orientation.LANDSCAPE));
    const bytes = await settle(driver.displayPilImage(grey(driver)));
    expect(bytes).toBeGreaterThan(0);
    expect(shown(panel)).toMatchObject(NATIVE[kind]);
    await settle(driver.setOrientation(Orientation.PORTRAIT));
    await settle(driver.displayPilImage(grey(driver)));
    expect(shown(panel)).toMatchObject(NATIVE[kind]);
  });

  // The orientations as for every display that is built in landscape: LANDSCAPE goes out as drawn, the reverse one half
  // turned, PORTRAIT a quarter turn anticlockwise and the reverse one a quarter turn clockwise.
  it.each([
    ["LANDSCAPE", "top left"],
    ["REVERSE_LANDSCAPE", "bottom right"],
    ["PORTRAIT", "bottom left"],
    ["REVERSE_PORTRAIT", "top right"],
  ] as const)("turns the picture in %s: the top left corner lands %s", async (name, corner) => {
    const { driver, panel } = await ready(kind);
    await settle(driver.setOrientation(Orientation[name]));
    const picture = grey(driver, 0);
    for (let y = 0; y < 64; y++)
      picture.fill(255, y * driver.getWidth() * 4, (y * driver.getWidth() + 64) * 4);
    await settle(driver.displayPilImage(picture));
    const { width, height, luma } = decodeJpeg(panel.frames.at(-1)!.jpeg);
    expect([width, height]).toEqual([NATIVE[kind].width, NATIVE[kind].height]);
    const corners = {
      "top left": [32, 32],
      "top right": [width - 32, 32],
      "bottom left": [32, height - 32],
      "bottom right": [width - 32, height - 32],
    } as const;
    for (const [place, [x, y]] of Object.entries(corners)) {
      expect(luma[y * width + x]! > 128, place).toBe(place === corner);
    }
  });

  it("refuses a part of a picture and a brightness that is none", async () => {
    const { driver } = await ready(kind);
    expect(await settle(driver.displayPilImage(new Uint8Array(4), 0, 0, 1, 1))).toBeInstanceOf(Error);
    expect(() => driver.setBrightness(101)).toThrow();
  });

  it("sends again only when the picture changes", async () => {
    const { driver, panel } = await ready(kind);
    await settle(driver.setBrightness(50));
    await settle(driver.displayPilImage(grey(driver)));
    expect(panel.frames).toHaveLength(1);
    // The same brightness changes nothing.
    await settle(driver.setBrightness(50));
    expect(panel.frames).toHaveLength(1);
  });

  it("repeats the picture until the send loop stops, so the panel does not fall back", async () => {
    if (kind === "aigo") return;
    const { driver, panel } = await ready(kind);
    const loop = new SendLoop(async (frame) => {
      await driver.displayPilImage(frame);
    }, idleResend(driver));
    loop.submit(grey(driver));
    // A fixed time: runAllTimersAsync would never end while the send loop repeats the picture.
    await vi.advanceTimersByTimeAsync(6000);
    const frames = panel.frames.length;
    expect(frames).toBeGreaterThan(2);
    loop.stop();
    await vi.advanceTimersByTimeAsync(6000);
    expect(panel.frames).toHaveLength(frames);
  });

  it("starts the picture counter again from 0 after 59 pictures", async () => {
    encoder.standIn = true;
    const { driver, panel } = await ready(kind);
    await settle(driver.setOrientation(Orientation.LANDSCAPE));
    for (let i = 0; i < 61; i++) {
      await settle(driver.displayPilImage(grey(driver, i)));
      await vi.advanceTimersByTimeAsync(1);
    }
    expect(panel.frames).toHaveLength(61);
    // AIGO writes a fixed byte; the others count the pictures.
    expect(panel.frames[59]!.counter).toBe(kind === "aigo" ? 0x34 : 59);
    expect(panel.frames[60]!.counter).toBe(kind === "aigo" ? 0x34 : 0);
  });
});

describe("the screen off of the Cooler Master display", { timeout: 60_000 }, () => {
  it("shows black after screenOff, also before the first picture", async () => {
    const { driver, panel } = await ready("coolerMaster");
    await settle(driver.screenOff());
    expect(shown(panel).value).toBe(0);
    await settle(driver.screenOn());
    await settle(driver.displayPilImage(grey(driver)));
    expect(shown(panel).value).toBe(200);
  });
  it("shows black after screenOff, also in the repeat, until screenOn", async () => {
    const { driver, panel } = await ready("coolerMaster");
    await settle(driver.displayPilImage(grey(driver)));
    await settle(driver.screenOff());
    expect(shown(panel).value).toBe(0);
    await settle(driver.resend());
    expect(shown(panel).value).toBe(0);
    // screenOn sends the picture of before again.
    await settle(driver.screenOn());
    expect(shown(panel).value).toBe(200);
    await settle(driver.screenOff());
    await settle(driver.setBrightness(30));
    expect(shown(panel).value).toBe(0);
  });

  it("keeps the darkness of a screen off through the brightness", async () => {
    const { driver, panel } = await ready("coolerMaster");
    await settle(driver.displayPilImage(grey(driver)));
    await settle(driver.screenOff());
    await settle(driver.setBrightness(30));
    expect(shown(panel).value).toBe(0);
  });

  it("dims with the slider", async () => {
    const { driver, panel } = await ready("coolerMaster");
    await settle(driver.setBrightness(50));
    expect(panel.frames).toHaveLength(0);
    await settle(driver.displayPilImage(grey(driver)));
    const half = shown(panel).value;
    expect(half).toBeLessThan(200);
    await settle(driver.setBrightness(100));
    expect(shown(panel).value).toBeGreaterThan(half);
  });
});

/**
 * A link that says a number of things that are no frame and is silent afterwards.
 * @param waitMs the read wait at which it says them
 * @param count how many
 * @returns the link
 */
function chattyLink(waitMs: number, count: number) {
  let left = count;
  return {
    closed: false,
    write: vi.fn(async () => undefined),
    read: vi.fn(async (timeoutMs: number) =>
      timeoutMs === waitMs && left-- > 0 ? new Uint8Array(1024) : null,
    ),
  };
}

describe("the reads of a text panel", () => {
  it.each([
    ["aigo", 0, 1],
    ["aigo", 3, 4],
    ["aigo", 40, DISCARD_REPORTS],
    ["thermaltake", 3, 0],
  ] as const)("throws old answers away (%s, %i of them: %i reads)", async (kind, stale, reads) => {
    const link = chattyLink(DISCARD_PAUSE_MS, stale);
    await settle(new LcdTextPanel(TEXT_PANELS[kind], link).initSize());
    expect(link.read.mock.calls.filter(([ms]) => ms === DISCARD_PAUSE_MS)).toHaveLength(reads);
  });

  it("gives up an answer after a number of reports that are none, with nothing to show of it", async () => {
    const link = chattyLink(REPLY_WAIT_MS, 40);
    const error = await settle(new LcdTextPanel(TEXT_PANELS.thermaltake, link).initSize());
    expect(error).toBeInstanceOf(NoAnswerError);
    expect((error as NoAnswerError).reply).toBe("");
    expect(link.read).toHaveBeenCalledTimes(REPLIES_PER_COMMAND);
  });
});

describe("the answers a text panel waits for", () => {
  it("does not judge an old refusal that AIGO still had to say", async () => {
    const { driver, panel } = await setup("aigo");
    const stale = new Uint8Array(1024);
    stale.set(frameText("1 500\r\n\r\n"));
    panel.say(stale);
    expect(await settle(driver.initSize())).toEqual(TEXT_PANELS.aigo.portrait);
  });

  it.each(["POST power 1", "STATE all 1"])("starts AIGO although it refuses `%s`", async (refuse) => {
    const { driver, panel } = await setup("aigo", { refuse });
    expect(await settle(driver.initSize())).toEqual(TEXT_PANELS.aigo.portrait);
    expect(panel.refused).toEqual([refuse]);
  });

  it("closes AIGO also when it refuses to show its own screen", async () => {
    const { driver, panel } = await ready("aigo");
    panel.behave({ refuse: "POST realtimeDisplay 1" });
    expect(await settle(driver.screenOff())).toBeUndefined();
    expect(panel.refused).toEqual(["POST realtimeDisplay 1"]);
  });

  it("fails a brightness command of the Thermaltake that gets no answer", async () => {
    const { driver, panel } = await ready("thermaltake");
    panel.behave({ deafFor: 99 });
    expect(await settle(driver.setBrightness(50))).toBeInstanceOf(NoAnswerError);
  });

  it("gives the Cooler Master its time after the start", async () => {
    const { driver } = await setup("coolerMaster", { answersAnyway: true });
    const from = Date.now();
    await settle(driver.initSize());
    expect(Date.now() - from).toBeGreaterThanOrEqual(200);
  });

  it("sends the heartbeat before a picture exactly when its time has passed", async () => {
    encoder.standIn = true;
    const panel = new FakeTextPanel("aigo");
    let time = 10_000;
    const link = await WebHidLink.open(panel.hid());
    const driver = new LcdTextPanel(TEXT_PANELS.aigo, link, Date.now, () => time);
    await settle(driver.initSize());
    const beats = () => panel.sent.filter(({ name }) => name === "STATE all 1").length;
    const start = beats();
    await settle(driver.displayPilImage(grey(driver)));
    expect(beats()).toBe(start);
    time += 2000;
    await settle(driver.displayPilImage(grey(driver, 100)));
    expect(beats()).toBe(start + 1);
  });
});

describe.each(KINDS)("losses of the %s display", (kind) => {
  it("fails like any connection when the display is closed in the middle", async () => {
    const { driver, link, panel } = await setup(kind, { delayMs: REPLY_WAIT_MS });
    const started = driver.initSize();
    await vi.advanceTimersByTimeAsync(0);
    await link.close();
    const result = await settle(started);
    if (kind !== "coolerMaster") expect(result).toBeInstanceOf(Error);
    expect(panel.sent.length).toBeLessThan(3);
    await expect(link.write(new Uint8Array(TEXT_PANELS[kind].reportBytes))).rejects.toThrow();
  });

  it("waits out a read that fails before its time", async () => {
    const link = {
      closed: false,
      write: vi.fn(async () => undefined),
      read: vi.fn(async () => null),
    };
    const driver = new LcdTextPanel(TEXT_PANELS[kind], link, () => 0);
    const error = await settle(driver.initSize());
    if (kind === "coolerMaster") {
      // Its source goes on without any answer.
      expect(error).toEqual(TEXT_PANELS.coolerMaster.portrait);
      return;
    }
    expect(error).toBeInstanceOf(NoAnswerError);
    expect(link.write.mock.calls.length).toBeLessThan(3);
  });
});
