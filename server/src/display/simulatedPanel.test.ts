import { describe, expect, it, vi } from "vitest";
import { Orientation } from "../../../src/shared/display/panelDriver";
import { Cmd, LcdCommRevA } from "../../../src/shared/display/drivers/lcdRevA";
import { SimulatedPanel } from "./simulatedPanel";

const SIZE = { width: 8, height: 4 };

/**
 * The shared protocol class writing into a simulated panel, the way the server drives the real one.
 * @param split feed every write byte by byte (writes that split headers and pixels)
 * @returns the panel, the driver and the bitmap callback
 */
function setup(split = false): {
  panel: SimulatedPanel;
  lcd: LcdCommRevA;
  onBitmap: ReturnType<typeof vi.fn>;
} {
  const onBitmap = vi.fn();
  const panel = new SimulatedPanel(SIZE, onBitmap);
  const lcd = new LcdCommRevA(
    {
      write: async (data) => {
        if (split) for (const byte of data) panel.receive(new Uint8Array([byte]));
        else panel.receive(data);
      },
      drain: async () => undefined,
    },
    SIZE.width,
    SIZE.height,
    16,
  );
  lcd.setDrainWrites(true);
  return { panel, lcd, onBitmap };
}

/**
 * A rectangle of one RGB565 colour.
 * @param pixels how many pixels
 * @param colour the RGB565 value
 * @returns the little-endian bytes
 */
function solid(pixels: number, colour: number): Uint8Array {
  const bytes = new Uint8Array(pixels * 2);
  for (let i = 0; i < pixels; i++) {
    bytes[i * 2] = colour & 255;
    bytes[i * 2 + 1] = colour >> 8;
  }
  return bytes;
}

/**
 * Read one pixel of the panel.
 * @param panel the panel
 * @param x the column
 * @param y the row
 * @returns the RGB565 value
 */
function pixelAt(panel: SimulatedPanel, x: number, y: number): number {
  const { rgb565, width } = panel.state();
  const index = (y * width + x) * 2;
  return rgb565[index]! | (rgb565[index + 1]! << 8);
}

/**
 * Six header bytes for a command, packed like `coordsHeader` of lcdRevA.ts.
 * @param command the command
 * @param x start x
 * @param y start y
 * @param endX end x
 * @param endY end y
 * @returns the header
 */
function header(command: number, x = 0, y = 0, endX = 0, endY = 0): Uint8Array {
  return new Uint8Array([
    x >> 2,
    ((x & 3) << 6) + (y >> 4),
    ((y & 15) << 4) + (endX >> 6),
    ((endX & 63) << 2) + (endY >> 8),
    endY & 255,
    command,
  ]);
}

describe("SimulatedPanel", () => {
  it.each([false, true])("shows a full frame and then a region (writes split: %s)", async (split) => {
    const { panel, lcd, onBitmap } = setup(split);
    await lcd.displayPilImage(solid(32, 0xf800));
    await lcd.displayPilImage(solid(4, 0x07e0), 2, 1, 2, 2);
    expect(pixelAt(panel, 0, 0)).toBe(0xf800);
    expect(pixelAt(panel, 2, 1)).toBe(0x07e0);
    expect(pixelAt(panel, 3, 2)).toBe(0x07e0);
    expect(pixelAt(panel, 4, 2)).toBe(0xf800);
    expect(onBitmap).toHaveBeenCalledTimes(2);
  });

  it("puts a region into the rows and columns that need the high bits of the header", async () => {
    const panel = new SimulatedPanel({ width: 320, height: 480 });
    panel.receive(header(Cmd.DISPLAY_BITMAP, 300, 400, 300, 400));
    panel.receive(solid(1, 0x07e0));
    expect(pixelAt(panel, 300, 400)).toBe(0x07e0);
  });

  it("follows the init sequence: screen on, brightness, orientation", async () => {
    const { panel, lcd } = setup();
    expect(panel.state()).toMatchObject({ screenOn: false, brightness: 0, width: 8, height: 4 });
    await lcd.screenOn();
    await lcd.setBrightness(15);
    await lcd.setOrientation(Orientation.LANDSCAPE);
    expect(panel.state()).toMatchObject({
      screenOn: true,
      brightness: 15,
      orientation: Orientation.LANDSCAPE,
      width: 4,
      height: 8,
    });
    await lcd.setOrientation(Orientation.REVERSE_PORTRAIT);
    expect(panel.state()).toMatchObject({ width: 8, height: 4, orientation: Orientation.REVERSE_PORTRAIT });
    await lcd.screenOff();
    expect(panel.state().screenOn).toBe(false);
  });

  it("clears and resets like the panel", async () => {
    const { panel, lcd } = setup();
    await lcd.setOrientation(Orientation.LANDSCAPE);
    await lcd.screenOn();
    await lcd.displayPilImage(solid(32, 0xffff));
    await lcd.clear();
    expect(pixelAt(panel, 1, 1)).toBe(0);
    await lcd.displayPilImage(solid(32, 0xffff));
    await lcd.reset();
    expect(panel.state()).toMatchObject({ screenOn: false, orientation: Orientation.PORTRAIT, width: 8 });
    expect(pixelAt(panel, 1, 1)).toBe(0);
  });

  it("ignores unknown commands and orientation codes", () => {
    const panel = new SimulatedPanel(SIZE);
    panel.receive(header(42));
    const orientation = new Uint8Array(16);
    orientation[5] = Cmd.SET_ORIENTATION;
    orientation[6] = 100 + 7;
    panel.receive(orientation);
    expect(panel.state()).toMatchObject({ orientation: Orientation.PORTRAIT, width: 8, height: 4 });
  });

  it("clears the picture on the CLEAR command alone, without a change of orientation", () => {
    const panel = new SimulatedPanel(SIZE);
    panel.receive(header(Cmd.DISPLAY_BITMAP, 0, 0, 7, 3));
    panel.receive(solid(32, 0xffff));
    expect(pixelAt(panel, 3, 2)).toBe(0xffff);
    panel.receive(header(Cmd.CLEAR));
    expect(pixelAt(panel, 3, 2)).toBe(0);
    expect(pixelAt(panel, 0, 0)).toBe(0);
  });

  it("keeps the orientation and the screen state on the CLEAR command (it is no reset)", () => {
    const panel = new SimulatedPanel(SIZE);
    const orientation = new Uint8Array(16);
    orientation[5] = Cmd.SET_ORIENTATION;
    orientation[6] = 100 + Orientation.LANDSCAPE;
    panel.receive(orientation);
    panel.receive(header(Cmd.SCREEN_ON));
    panel.receive(header(Cmd.DISPLAY_BITMAP, 0, 0, 3, 7));
    panel.receive(solid(32, 0xffff));
    panel.receive(header(Cmd.CLEAR));
    expect(panel.state()).toMatchObject({
      screenOn: true,
      orientation: Orientation.LANDSCAPE,
      width: 4,
      height: 8,
    });
  });

  it("goes on with the next command when it follows the last pixel in the same write", () => {
    const onBitmap = vi.fn();
    const panel = new SimulatedPanel(SIZE, onBitmap);
    const joined = new Uint8Array([
      ...header(Cmd.DISPLAY_BITMAP, 1, 1, 1, 1),
      ...solid(1, 0x07e0),
      ...header(Cmd.SCREEN_ON),
      ...header(Cmd.DISPLAY_BITMAP, 2, 1, 2, 1),
      ...solid(1, 0x001f),
    ]);
    panel.receive(joined);
    expect(onBitmap).toHaveBeenCalledTimes(2);
    expect(panel.state().screenOn).toBe(true);
    expect(pixelAt(panel, 1, 1)).toBe(0x07e0);
    expect(pixelAt(panel, 2, 1)).toBe(0x001f);
  });

  it("drops pixels of a rectangle that reaches beyond the picture", () => {
    const panel = new SimulatedPanel(SIZE);
    panel.receive(header(Cmd.DISPLAY_BITMAP, 6, 3, 9, 3));
    panel.receive(solid(4, 0x001f));
    expect(pixelAt(panel, 6, 3)).toBe(0x001f);
    expect(pixelAt(panel, 7, 3)).toBe(0x001f);
    expect(panel.state().rgb565).toHaveLength(64);
  });

  it("does not wrap the columns beyond the right edge into the next row", () => {
    const panel = new SimulatedPanel(SIZE);
    panel.receive(header(Cmd.DISPLAY_BITMAP, 6, 1, 9, 1));
    panel.receive(solid(4, 0x001f));
    expect(pixelAt(panel, 6, 1)).toBe(0x001f);
    expect(pixelAt(panel, 7, 1)).toBe(0x001f);
    for (let x = 0; x < 8; x++) expect(pixelAt(panel, x, 2)).toBe(0);
  });

  it("hands out a copy of the picture", async () => {
    const { panel, lcd } = setup();
    const before = panel.state().rgb565;
    await lcd.displayPilImage(solid(32, 0xffff));
    expect(before[0]).toBe(0);
  });
});
