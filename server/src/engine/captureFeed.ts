/**
 * From "the card painted" to a frame in the engine: on every request the page is captured and a changed picture is
 * handed on. Requests that arrive while a capture runs are folded into one more capture afterwards, so a page that
 * paints faster than it can be captured never piles up captures, and its newest picture is always taken (the
 * renderer of the exe does the same with its `rendered` signal).
 */

import type { WebsiteCaptureResult } from "../../../src/shared/ipc";
import type { RgbaImage } from "../../../src/shared/display/rgb565";
import { errorMessage } from "../../../src/shared/diagnostics/errorMessage";

/** What a {@link CaptureFeed} connects. */
export interface CaptureFeedOptions {
  /** Capture the page (the host's `capture`). */
  readonly capture: () => Promise<WebsiteCaptureResult | null>;
  /** A changed picture (the engine's `submit`). */
  readonly submit: (image: RgbaImage) => void;
  readonly log: { debug(message: string): void };
}

/** Captures a page on request. */
export class CaptureFeed {
  private readonly options: CaptureFeedOptions;
  private running: Promise<void> | null = null;
  private again = false;

  /** @param options the capture and where its pictures go */
  constructor(options: CaptureFeedOptions) {
    this.options = options;
  }

  /** The page painted: capture it (now, or once more after the capture that runs). */
  request(): void {
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = this.run().finally(() => {
      this.running = null;
    });
  }

  /** @returns resolves once no capture runs or waits */
  async idle(): Promise<void> {
    while (this.running) await this.running;
  }

  /** Capture until no request is left. */
  private async run(): Promise<void> {
    do {
      this.again = false;
      try {
        const result = await this.options.capture();
        if (result?.changed) {
          this.options.submit({ data: result.data, width: result.width, height: result.height });
        }
      } catch (error) {
        this.options.log.debug(`Capture failed (${errorMessage(error)}).`);
      }
    } while (this.again);
  }
}
