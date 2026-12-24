import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LcdCommRevA } from "../../../src/shared/display/drivers/lcdRevA";
import { decodePng } from "../render/pngFrame";
import { PngFileLink } from "./pngFileLink";

const SIZE = { width: 4, height: 2 };
let files: Map<string, Uint8Array>;
const fs = {
  writeFile: vi.fn(async (file: string, data: Uint8Array) => {
    files.set(file, data);
  }),
  rename: vi.fn(async (from: string, to: string) => {
    files.set(to, files.get(from)!);
    files.delete(from);
  }),
};

/**
 * A white frame of the simulated size.
 * @returns RGB565 bytes
 */
function white(): Uint8Array {
  return new Uint8Array(SIZE.width * SIZE.height * 2).fill(255);
}

/**
 * The first pixel of the written file.
 * @returns its RGBA values
 */
function firstPixel(): number[] {
  return [...decodePng(files.get("out.png")!).data.subarray(0, 4)];
}

beforeEach(() => {
  vi.useFakeTimers();
  files = new Map();
  fs.writeFile.mockClear();
  fs.rename.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("PngFileLink", () => {
  it("writes the picture through a temporary file once it changed, black while the screen is off", async () => {
    const link = new PngFileLink({ size: SIZE, file: "out.png", fs });
    const lcd = new LcdCommRevA(link, SIZE.width, SIZE.height);
    lcd.setDrainWrites(true);
    await link.flush();
    expect(fs.writeFile).not.toHaveBeenCalled();

    const showing = lcd.displayPilImage(white());
    await vi.runAllTimersAsync();
    await showing;
    await link.flush();
    expect(fs.writeFile).toHaveBeenCalledWith("out.png.tmp", expect.any(Uint8Array));
    expect(files.has("out.png.tmp")).toBe(false);
    expect(firstPixel()).toEqual([0, 0, 0, 255]);

    const on = lcd.screenOn();
    await vi.runAllTimersAsync();
    await on;
    await link.flush();
    expect(firstPixel()).toEqual([255, 255, 255, 255]);
    expect(decodePng(files.get("out.png")!).width).toBe(4);

    await link.flush();
    expect(fs.writeFile).toHaveBeenCalledTimes(2);
  });

  it("writes on its interval and once more when it stops", async () => {
    const link = new PngFileLink({ size: SIZE, file: "out.png", fs, intervalMs: 500 });
    link.start();
    link.start();
    await link.write(new Uint8Array([0, 0, 0, 0, 0, 109]));
    await vi.advanceTimersByTimeAsync(500);
    expect(fs.writeFile).toHaveBeenCalledTimes(1);
    await link.write(new Uint8Array([0, 0, 0, 0, 0, 108]));
    await link.stop();
    expect(fs.writeFile).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2000);
    expect(fs.writeFile).toHaveBeenCalledTimes(2);
    await link.drain();
  });

  it("writes nothing for a command that changes nothing, and nothing after it was stopped", async () => {
    const link = new PngFileLink({ size: SIZE, file: "out.png", fs, intervalMs: 500 });
    link.start();
    await link.write(new Uint8Array([0, 0, 0, 0, 0, 109]));
    await link.flush();
    expect(fs.writeFile).toHaveBeenCalledTimes(1);
    // The screen is already on, and an unknown command shows nothing new.
    await link.write(new Uint8Array([0, 0, 0, 0, 0, 109]));
    await link.write(new Uint8Array([0, 0, 0, 0, 0, 42]));
    await link.flush();
    expect(fs.writeFile).toHaveBeenCalledTimes(1);

    await link.stop();
    await link.write(new Uint8Array([0, 0, 0, 0, 0, 108]));
    await vi.advanceTimersByTimeAsync(5000);
    expect(fs.writeFile).toHaveBeenCalledTimes(1);
  });

  it("uses one second when no interval is given", async () => {
    const link = new PngFileLink({ size: SIZE, file: "out.png", fs });
    link.start();
    await link.write(new Uint8Array([0, 0, 0, 0, 0, 109]));
    await vi.advanceTimersByTimeAsync(999);
    expect(fs.writeFile).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(fs.writeFile).toHaveBeenCalledTimes(1);
    await link.stop();
  });

  it("can be stopped without having been started", async () => {
    const link = new PngFileLink({ size: SIZE, file: "out.png", fs });
    await expect(link.stop()).resolves.toBeUndefined();
    expect(fs.writeFile).not.toHaveBeenCalled();
  });

  it("reports a failed write and keeps running", async () => {
    const onError = vi.fn();
    const failing = { ...fs, rename: vi.fn(async () => Promise.reject(new Error("disk full"))) };
    const link = new PngFileLink({ size: SIZE, file: "out.png", fs: failing, onError });
    await link.write(new Uint8Array([0, 0, 0, 0, 0, 109]));
    await link.flush();
    expect(onError).toHaveBeenCalledWith(expect.any(Error));
    const silent = new PngFileLink({ size: SIZE, file: "out.png", fs: failing });
    await silent.write(new Uint8Array([0, 0, 0, 0, 0, 109]));
    await expect(silent.flush()).resolves.toBeUndefined();
  });
});
