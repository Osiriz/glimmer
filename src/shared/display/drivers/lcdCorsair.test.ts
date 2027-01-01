import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeJpeg } from "../../../testContracts/jpegDecoder";
import { FakeCorsair, type FakeCorsairProductId } from "../../../testContracts/fakeCorsair";
import { CORSAIR_MODELS } from "../usb/corsairLcd";
import { Orientation } from "../panelDriver";
import { FatalSerialError } from "../serialErrors";
import { idleResend, SendLoop } from "../sendLoop";
import { WebHidLink } from "../usb/webHidLink";
import { UsbHidLink } from "../usb/usbHidLink";
import { LcdCorsair } from "./lcdCorsair";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const IDS: readonly FakeCorsairProductId[] = [0x0c39, 0x0c33, 0x0c4e, 0x0c43, 0x0c42, 0x0c55, 0x0c57];

/**
 * A driver on a cap.
 * @param productId which cap
 * @param panel the cap
 * @returns the driver, its link and the cap
 */
async function setup(productId: FakeCorsairProductId = 0x0c39, panel = new FakeCorsair(productId)) {
  const link = await WebHidLink.open(panel.hid());
  const driver = new LcdCorsair(link, CORSAIR_MODELS[IDS.indexOf(productId)]!);
  return { driver, link, panel };
}

/**
 * The byte 2 of each model, from the table of the plan.
 * @param productId the product ID
 * @returns the byte
 */
const modeOf = (productId: FakeCorsairProductId): number =>
  ({ 0x0c39: 0x40, 0x0c33: 0x40, 0x0c4e: 0x01, 0x0c43: 0x01, 0x0c42: 0x00, 0x0c55: 0x00, 0x0c57: 0x00 })[
    productId
  ]!;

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
 * A driver that has started its cap.
 * @param productId which cap
 * @param panel the cap
 * @returns the driver, its link and the cap
 */
async function ready(productId: FakeCorsairProductId = 0x0c39, panel = new FakeCorsair(productId)) {
  const made = await setup(productId, panel);
  await settle(made.driver.initSize());
  return made;
}

/**
 * A picture of one grey value.
 * @param driver the driver
 * @param value the grey
 * @returns RGBA of the size of its current orientation
 */
const grey = (driver: LcdCorsair, value = 200) =>
  new Uint8Array(driver.getWidth() * driver.getHeight() * 4).fill(value);

/**
 * The size and the middle pixel of a picture the cap got.
 * @param panel the cap
 * @returns both, of the last picture
 */
function shown(panel: FakeCorsair) {
  const { width, height, luma } = decodeJpeg(panel.frames.at(-1)!.jpeg);
  return { width, height, value: Math.round(luma[(height >> 1) * width + (width >> 1)]!) };
}

describe("the start of the Corsair LCD caps", () => {
  it("sends nothing to start, and names the 480x480 of the round panel", async () => {
    for (const productId of IDS) {
      const { driver, panel } = await setup(productId);
      expect(await settle(driver.initSize())).toEqual({ width: 480, height: 480 });
      expect(panel.reports).toBe(0);
      expect(panel.frames).toHaveLength(0);
    }
  });

  it("names what the round panel can do", async () => {
    const { driver } = await ready();
    expect(driver.capabilities).toMatchObject({
      dimming: true,
      reset: false,
      partial: false,
      pixelFormat: "rgba",
      resendMs: 1000,
      round: true,
      // The bytes of a report that are not picture.
      rectOverheadBytes: 7,
    });
    expect(driver.getPortraitSize()).toEqual({ width: 480, height: 480 });
  });

  it("refuses a part of a picture and a brightness that is none", async () => {
    const { driver } = await ready();
    expect(await settle(driver.displayPilImage(new Uint8Array(4), 0, 0, 1, 1))).toBeInstanceOf(Error);
    expect(() => driver.setBrightness(101)).toThrow();
  });

  it("sends nothing on a resend before the first picture", async () => {
    const { driver, panel } = await ready();
    expect(await settle(driver.resend())).toBeUndefined();
    expect(panel.reports).toBe(0);
    await settle(driver.screenOn());
    expect(panel.reports).toBe(0);
  });

  it("sends nothing when a screen that was never off is turned on, or one without a picture", async () => {
    const { driver, panel } = await ready();
    await settle(driver.screenOff());
    const off = panel.frames.length;
    expect(await settle(driver.screenOn())).toBeUndefined();
    expect(panel.frames).toHaveLength(off);
    await settle(driver.displayPilImage(grey(driver)));
    await settle(driver.screenOn());
    expect(panel.frames).toHaveLength(off + 1);
  });

  it("refuses a picture of which only one side is whole", async () => {
    const { driver, panel } = await ready();
    const line = new Uint8Array(480 * 4);
    expect(await settle(driver.displayPilImage(line, 0, 0, 480, 1))).toBeInstanceOf(Error);
    expect(await settle(driver.displayPilImage(line, 0, 0, 1, 480))).toBeInstanceOf(Error);
    expect(panel.reports).toBe(0);
  });
});

// Every picture is a real JPEG of 480x480, which is slow with coverage.
describe("the pictures of the Corsair LCD caps", { timeout: 60_000 }, () => {
  it("sends the whole picture as slices of the worked-out sizes", async () => {
    const { driver, panel } = await ready(0x0c39);
    const bytes = await settle(driver.displayPilImage(grey(driver)));
    // The middle pixel of a grey picture comes out as the grey that was drawn.
    expect(shown(panel)).toMatchObject({ width: 480, height: 480, value: 200 });
    expect(bytes).toBe(panel.reports * 1023);
    expect(panel.reports).toBeGreaterThan(1);
    // The slice headers of the first report are the bytes of the example, whatever the JPEG holds.
    expect([...panel.received[0]!.subarray(0, 4)]).toEqual([0x02, 0x05, 0x40, 0x00]);
    expect(panel.received[0]!.length).toBe(1024);
  });

  // The orientations as for every display that is built in landscape: LANDSCAPE goes out as drawn, the reverse one half
  // turned, PORTRAIT a quarter turn anticlockwise and the reverse one a quarter turn clockwise.
  it.each([
    ["LANDSCAPE", "top left"],
    ["REVERSE_LANDSCAPE", "bottom right"],
    ["PORTRAIT", "bottom left"],
    ["REVERSE_PORTRAIT", "top right"],
  ] as const)("turns the picture in %s: the top left corner lands %s", async (name, corner) => {
    const { driver, panel } = await ready();
    await settle(driver.setOrientation(Orientation[name]));
    const picture = grey(driver, 0);
    for (let y = 0; y < 64; y++)
      picture.fill(255, y * driver.getWidth() * 4, (y * driver.getWidth() + 64) * 4);
    await settle(driver.displayPilImage(picture));
    const { width, height, luma } = decodeJpeg(panel.frames.at(-1)!.jpeg);
    expect([width, height]).toEqual([480, 480]);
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

  it("keeps the byte 2 of each model in its slice headers", async () => {
    for (const productId of IDS) {
      const { driver, panel } = await ready(productId);
      await settle(driver.displayPilImage(grey(driver)));
      expect(panel.received[0]![2]).toBe(modeOf(productId));
    }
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
    // Black stays black at any brightness: the same picture is sent again, like to the text panels.
    await settle(driver.displayPilImage(grey(driver, 0)));
    await settle(driver.setBrightness(60));
    expect(shown(panel).value).toBe(0);
  });

  it("shows black after screenOff, also in the repeat, until screenOn", async () => {
    const { driver, panel } = await ready();
    await settle(driver.screenOff());
    expect(shown(panel).value).toBe(0);
    await settle(driver.screenOn());
    await settle(driver.displayPilImage(grey(driver)));
    await settle(driver.screenOff());
    expect(shown(panel).value).toBe(0);
    await settle(driver.resend());
    expect(shown(panel).value).toBe(0);
    // The screen on again sends the picture of before.
    await settle(driver.screenOn());
    expect(shown(panel).value).toBe(200);
  });

  it("repeats the picture until the send loop stops, so the cap does not fall back", async () => {
    const { driver, panel } = await ready(0x0c39, new FakeCorsair(0x0c39, { blanksAfterMs: 1200 }));
    const loop = new SendLoop(async (frame) => {
      await driver.displayPilImage(frame);
    }, idleResend(driver));
    loop.submit(grey(driver));
    // A picture at 0 s and 0.9 s, then quiet; the repeat keeps the picture up.
    await vi.advanceTimersByTimeAsync(900);
    loop.submit(grey(driver, 100));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(panel.blank).toBe(false);
    // Fixed times: runAllTimersAsync would never end while the send loop repeats the picture.
    const at = panel.frames.map((frame) => frame.at);
    let largest = 0;
    for (let i = 1; i < at.length; i++) largest = Math.max(largest, at[i]! - at[i - 1]!);
    expect(largest).toBeLessThanOrEqual(1200);
    expect(at.length).toBeGreaterThan(5);
    loop.stop();
    const sent = panel.frames.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(panel.frames).toHaveLength(sent);
  });
});

/**
 * A report of 1023 bytes that holds a part of a picture.
 * @param piece the JPEG bytes of the slice
 * @param index the number of the slice
 * @param last whether it ends the JPEG
 * @param mode byte 2
 * @returns the payload without the report ID
 */
function slice(piece: ArrayLike<number>, index: number, last: boolean, mode: number): Uint8Array {
  const report = new Uint8Array(1023);
  report[0] = 0x05;
  report[1] = mode;
  report[2] = last ? 1 : 0;
  report[3] = index & 0xff;
  report[4] = (index >> 8) & 0xff;
  report[5] = piece.length & 0xff;
  report[6] = (piece.length >> 8) & 0xff;
  report.set(piece, 7);
  return report;
}

/**
 * A report on the wire, with the report ID `02` in front.
 * @param report the payload without the report ID
 * @returns the bytes on the wire
 */
const wire = (report: Uint8Array) => Uint8Array.from([0x02, ...report]);

describe("the reports the Corsair LCD caps refuse", () => {
  it("takes nothing but the picture report, and no feature report at all", async () => {
    const panel = new FakeCorsair(0x0c39);
    const device = panel.hid();
    await device.open();
    // The LED colours of the XC7 (`02 07`), and any other report ID, are not written.
    for (const [id, first] of [
      [0x02, 0x07],
      [0x02, 0x06],
      [0x03, 0x05],
      [0x00, 0x05],
      [0x05, 0x05],
    ] as const) {
      const other = new Uint8Array(1023);
      other[0] = first;
      await expect(device.sendReport(id, other)).rejects.toThrow();
    }
    // The feature reports of the sources: brightness, rotation, power, hardware mode and firmware.
    for (const body of [
      Uint8Array.from([0x0b]),
      Uint8Array.from([0x0c]),
      Uint8Array.from([0x19]),
      Uint8Array.from([0x1d]),
      Uint8Array.from([0x1e]),
      Uint8Array.from([0x05]),
    ]) {
      await expect(device.sendFeatureReport(0x03, body)).rejects.toThrow();
    }
    for (const id of [0x03, 0x05]) {
      await expect(device.sendFeatureReport(id, new Uint8Array(2))).rejects.toThrow();
    }
    // A report of the wrong length is refused.
    await expect(device.sendReport(0x02, new Uint8Array(1022))).rejects.toThrow();
    expect(panel.reports).toBe(0);
  });

  it("refuses a slice that is built wrong, and takes a real picture", async () => {
    const { driver, panel } = await ready();
    await settle(driver.displayPilImage(grey(driver)));
    const jpeg = panel.frames[0]!.jpeg;
    const mode = modeOf(0x0c39);
    // A slice before the last one that is not full.
    expect(() => panel.receive(wire(slice([1, 2, 3], 0, false, mode)))).toThrow();
    // A first slice that is not numbered 0.
    expect(() => panel.receive(wire(slice(jpeg.subarray(0, 1016), 1, false, mode)))).toThrow();
    // A slice with the wrong byte 2.
    expect(() => panel.receive(wire(slice(jpeg.subarray(0, 1016), 0, false, 0x07)))).toThrow();
    // A first slice that is right, then one that does not follow it.
    panel.receive(wire(slice(jpeg.subarray(0, 1016), 0, false, mode)));
    expect(panel.frames).toHaveLength(1);
    expect(() => panel.receive(wire(slice(jpeg.subarray(1016, 2032), 5, false, mode)))).toThrow();
    // The last slice that is not zero-padded.
    const padded = slice([...jpeg.subarray(0, 10)], 1, true, mode);
    padded[padded.length - 1] = 1;
    expect(() => panel.receive(wire(padded))).toThrow();
    // A JPEG that does not end.
    expect(() => panel.receive(wire(slice([...jpeg.subarray(0, 500)], 1, true, mode)))).toThrow();
    // A picture of another size: the same bytes, but the height in the file says one more row.
    const wrong = new Uint8Array(jpeg);
    wrong[157] = (wrong[157]! + 1) & 0xff;
    const count = Math.ceil(wrong.length / 1016);
    for (let index = 0; index < count; index++) {
      const piece = [...wrong.subarray(index * 1016, Math.min((index + 1) * 1016, wrong.length))];
      const report = slice(piece, index, index + 1 === count, mode);
      if (index + 1 === count) expect(() => panel.receive(wire(report))).toThrow();
      else panel.receive(wire(report));
    }
    // A real picture report is taken, whatever face it comes from.
    const pieces = Math.ceil(jpeg.length / 1016);
    for (let index = 0; index < pieces; index++) {
      panel.receive(
        wire(
          slice(
            [...jpeg.subarray(index * 1016, Math.min((index + 1) * 1016, jpeg.length))],
            index,
            index + 1 === pieces,
            mode,
          ),
        ),
      );
    }
    expect(panel.frames).toHaveLength(2);
  });
});

describe("losses of the Corsair LCD caps", () => {
  it("fails like any connection when the display is gone in the middle of a picture", async () => {
    const panel = new FakeCorsair(0x0c39, { hold: 1 });
    const { driver, link } = await setup(0x0c39, panel);
    await settle(driver.initSize());
    const sending = driver.displayPilImage(grey(driver));
    await vi.advanceTimersByTimeAsync(1);
    // The first write is held; closing the link ends the picture in the middle.
    await link.close();
    panel.releaseWrites();
    const result = await settle(sending);
    expect(result).toBeInstanceOf(FatalSerialError);
    expect(panel.frames).toHaveLength(0);
    await expect(link.write(new Uint8Array(1023), 0x02)).rejects.toBeInstanceOf(FatalSerialError);
  });

  it("starts again after it was plugged in again", async () => {
    const panel = new FakeCorsair(0x0c39);
    const first = await setup(0x0c39, panel);
    await settle(first.driver.initSize());
    await settle(first.driver.displayPilImage(grey(first.driver)));
    panel.gone = true;
    const lost = settle(first.driver.displayPilImage(grey(first.driver, 100)));
    await vi.advanceTimersByTimeAsync(0);
    expect(await lost).toBeInstanceOf(FatalSerialError);
    panel.plugIn();
    const again = await setup(0x0c39, panel);
    expect(await settle(again.driver.initSize())).toEqual({ width: 480, height: 480 });
    expect(await settle(again.driver.displayPilImage(grey(again.driver)))).toBeGreaterThan(0);
    expect(panel.frames.at(-1)!.jpeg.length).toBeGreaterThan(0);
  });
});

describe("the Corsair LCD caps in the server", () => {
  it("is written with the report ID in front of reports of 1024 bytes", async () => {
    const panel = new FakeCorsair(0x0c4e, { blanksAfterMs: 1200 });
    const link = await UsbHidLink.open(panel.usb(), { maxReportBytes: 1024 });
    const driver = new LcdCorsair(link, CORSAIR_MODELS[2]!);
    await settle(driver.initSize());
    expect(panel.reports).toBe(0);
    await settle(driver.displayPilImage(grey(driver)));
    expect(shown(panel)).toMatchObject({ width: 480, height: 480, value: 200 });
    // The same bytes on the wire as over WebHID: the report ID `02` in front.
    expect([...panel.received[0]!.subarray(0, 4)]).toEqual([0x02, 0x05, 0x01, 0x00]);
    expect(panel.received[0]!.length).toBe(1024);
    await link.close();
  });
});
