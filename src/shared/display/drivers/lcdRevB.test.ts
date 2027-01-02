import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakePort } from "../../../testContracts/fakePort";
import { FatalSerialError, NoAnswerError } from "../serialErrors";
import { LcdCommRevB, REV_B_COOLDOWN_MS } from "./lcdRevB";

const HELLO = [0xca, 0x48, 0x45, 0x4c, 0x4c, 0x4f];
const answer = (variant: number) => Uint8Array.of(...HELLO, 0x0a, variant, 0, 0xca);

// A panel that answers to HELLO.
const panel = (variant: number) => new FakePort((data) => (data[0] === 0xca ? answer(variant) : null));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

// Let every pause pass until the promise ends.
async function finish<T>(promise: Promise<T>): Promise<T> {
  promise.catch(() => undefined);
  await vi.runAllTimersAsync();
  return promise;
}

describe("LcdCommRevB", () => {
  it.each([
    [0x01, false],
    [0x02, false],
    [0x11, true],
    [0x12, true],
    [0x77, false],
  ])("learns from variant %i whether the backlight dims: %s", async (variant, dimming) => {
    const lcd = new LcdCommRevB(panel(variant));
    expect(await finish(lcd.initSize())).toEqual({ width: 320, height: 480 });
    expect(lcd.capabilities.dimming).toBe(dimming);
    expect(lcd.capabilities.reset).toBe(false);
  });

  it("finds the answer behind other bytes and when it comes in parts", async () => {
    const port = new FakePort();
    const lcd = new LcdCommRevB(port);
    const size = lcd.initSize();
    await vi.advanceTimersByTimeAsync(10);
    port.say(Uint8Array.of(1, 2, 0xca, ...answer(0x11).subarray(0, 4)));
    port.say(answer(0x11).subarray(4));
    await finish(size);
    expect(lcd.capabilities.dimming).toBe(true);
  });

  it("asks again, and gives up without sending anything else when nobody answers", async () => {
    const port = new FakePort();
    const lcd = new LcdCommRevB(port);
    await expect(finish(lcd.initSize())).rejects.toBeInstanceOf(FatalSerialError);
    expect(port.writes.length).toBeGreaterThan(1);
    expect(port.writes.every((write) => write[0] === 0xca)).toBe(true);
    // Whole commands for a Rev A panel (6 bytes each), should it be one.
    expect(port.take().length % 6).toBe(0);
  });

  it("keeps the next command away until the pause after a picture is over", async () => {
    const port = panel(0x11);
    const lcd = new LcdCommRevB(port);
    await finish(lcd.initSize());
    port.take();
    void lcd.displayPilImage(new Uint8Array(8), 0, 0, 2, 2);
    void lcd.setBrightness(50);
    await vi.advanceTimersByTimeAsync(REV_B_COOLDOWN_MS - 1);
    expect(port.writes.map((write) => write[0])).toEqual([0xcc, 0]);
    await vi.advanceTimersByTimeAsync(1);
    expect(port.writes.at(-1)![0]).toBe(0xce);
  });

  it("refuses a brightness that is no percentage", () => {
    const lcd = new LcdCommRevB(panel(0x11));
    for (const level of [-1, 101, Number.NaN]) expect(() => lcd.setBrightness(level)).toThrow(/Brightness/);
  });

  it("does nothing for a reset, which the panel does not have", async () => {
    const port = panel(0x11);
    const lcd = new LcdCommRevB(port);
    await lcd.reset();
    await lcd.screenOn();
    expect(port.writes).toEqual([]);
  });
});

describe("LcdCommRevB, what the log is told", () => {
  it("notes a variant it does not know, and nothing for one it knows", async () => {
    const odd = new LcdCommRevB(panel(0x77));
    await finish(odd.initSize());
    expect(odd.notes).toEqual(["unknown panel variant 0x77"]);
    const known = new LcdCommRevB(panel(0x12));
    await finish(known.initSize());
    expect(known.notes).toEqual([]);
  });

  it("names the start of an unexpected answer", async () => {
    const lcd = new LcdCommRevB(new FakePort(() => Uint8Array.of(7, 8)));
    await expect(finish(lcd.initSize())).rejects.toThrow("unexpected answer to HELLO (07 08 07 08");
  });
});

describe("LcdCommRevB, answers that are none", () => {
  it("shows no more of an unexpected answer than the driver reads", async () => {
    const lcd = new LcdCommRevB(new FakePort(() => new Uint8Array(30).fill(7)));
    const failure = await finish(lcd.initSize()).catch((error: unknown) => error);
    expect((failure as NoAnswerError).reply.split(" ")).toHaveLength(10);
  });

  it("does not take an answer that is cut off", async () => {
    let asked = 0;
    const cut = new FakePort(() => (asked++ === 0 ? answer(0x11).subarray(0, 8) : null));
    const lcd = new LcdCommRevB(cut);
    await expect(finish(lcd.initSize())).rejects.toBeInstanceOf(NoAnswerError);
  });

  it("names no answer on a connection that cannot be listened to", async () => {
    const lcd = new LcdCommRevB({ write: async () => undefined });
    const failure = await finish(lcd.initSize()).catch((error: unknown) => error);
    expect((failure as NoAnswerError).reply).toBe("");
  });

  it("writes a variant with two digits", async () => {
    const lcd = new LcdCommRevB(panel(0x05));
    await finish(lcd.initSize());
    expect(lcd.notes).toEqual(["unknown panel variant 0x05"]);
  });
});

const lighting = (r: number, g: number, b: number) => [0xcd, r, g, b, 0, 0, 0, 0, 0, 0xcd];

describe("LcdCommRevB, the LEDs on the back", () => {
  it.each([
    [0x01, false],
    [0x02, true],
    [0x11, false],
    [0x12, true],
  ])("knows from variant %i whether it has them: %s", async (variant, leds) => {
    const port = panel(variant);
    const lcd = new LcdCommRevB(port);
    await finish(lcd.initSize());
    port.take();
    expect(lcd.capabilities.leds ?? false).toBe(leds);
    await finish(lcd.setLedColor([10, 20, 30]));
    expect([...port.take()]).toEqual(leds ? lighting(10, 20, 30) : []);
  });

  it("turns lit LEDs off with the screen, and says nothing about dark ones", async () => {
    const port = panel(0x12);
    const lcd = new LcdCommRevB(port);
    await finish(lcd.initSize());
    await finish(lcd.setLedColor([1, 0, 0]));
    port.take();
    await finish(lcd.screenOff());
    expect([...port.take()].slice(10)).toEqual(lighting(0, 0, 0));
    await finish(lcd.screenOff());
    expect(port.take()).toHaveLength(10);
  });
});
