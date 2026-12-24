/**
 * The simulated display of the server (D50): a `SerialWriter` that feeds a
 * `SimulatedPanel` and writes what it shows into a PNG file, so the server runs without a panel (development, the
 * CI integration test). The file is written at most once per interval and only after the picture changed;
 * a dark screen (after `screenOff()`) is written black, as the panel looks then.
 */

import type { DisplaySize, SerialWriter } from "../../../src/shared/display/panelDriver";
import { encodePng, rgb565ToRgba } from "../render/pngFrame";
import { SimulatedPanel } from "./simulatedPanel";

/** The file access of the link. */
export interface PngFileFs {
  writeFile(file: string, data: Uint8Array): Promise<void>;
  rename(from: string, to: string): Promise<void>;
}

/** How the simulated display is set up. */
export interface PngFileLinkOptions {
  /** The panel in portrait (one of the simulated sizes of D50). */
  readonly size: DisplaySize;
  /** Where the picture is written. */
  readonly file: string;
  readonly fs: PngFileFs;
  /** The shortest time between two files (1 s by default). */
  readonly intervalMs?: number;
  /** Called when a file could not be written (the link keeps running). */
  readonly onError?: (error: unknown) => void;
}

/** A display that only exists as a PNG file. */
export class PngFileLink implements SerialWriter {
  readonly panel: SimulatedPanel;
  private readonly options: PngFileLinkOptions;
  private dirty = false;
  private screenWasOn = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private writing: Promise<void> = Promise.resolve();

  /** @param options the size, file and file access */
  constructor(options: PngFileLinkOptions) {
    this.options = options;
    this.panel = new SimulatedPanel(options.size, () => {
      this.dirty = true;
    });
  }

  /**
   * Take bytes as the serial port would.
   * @param data the bytes
   * @returns resolves at once
   */
  async write(data: Uint8Array): Promise<void> {
    this.panel.receive(data);
    // Turning the screen on or off changes the picture too.
    const on = this.panel.state().screenOn;
    if (on !== this.screenWasOn) {
      this.screenWasOn = on;
      this.dirty = true;
    }
  }

  /** @returns resolves at once (nothing is buffered) */
  async drain(): Promise<void> {}

  /** Start writing the file once per interval. */
  start(): void {
    this.timer ??= setInterval(() => void this.flush(), this.options.intervalMs ?? 1000);
  }

  /** Stop the interval and write the last picture. */
  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.flush();
  }

  /**
   * Write the file now if the picture changed (through a temporary file, so a reader never sees half a PNG).
   * @returns resolves once the file is written or the write failed
   */
  flush(): Promise<void> {
    this.writing = this.writing.then(async () => {
      if (!this.dirty) return;
      this.dirty = false;
      const state = this.panel.state();
      const rgb565 = state.screenOn ? state.rgb565 : new Uint8Array(state.rgb565.length);
      const png = encodePng(rgb565ToRgba(rgb565, state.width, state.height));
      const temporary = `${this.options.file}.tmp`;
      try {
        await this.options.fs.writeFile(temporary, png);
        await this.options.fs.rename(temporary, this.options.file);
      } catch (error) {
        this.options.onError?.(error);
      }
    });
    return this.writing;
  }
}
