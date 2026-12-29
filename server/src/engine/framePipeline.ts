/**
 * Frame to panel: RGBA from a source, converted to the pixel format of the panel, compared with what the
 * panel shows, and only the changed rectangles sent through the driver. It is built from
 * the shared parts of the app: `FrameConverter`, `PixelDiff`, `sendFrame`, `SendLoop` (the newest frame wins, retries
 * with backoff) and the `TransferHistory` of the status page.
 */

import type { PanelDriver } from "../../../src/shared/display/panelDriver";
import { createFrameConverter } from "../../../src/shared/display/frameConverter";
import type { FrameConverter } from "../../../src/shared/display/frameConverter";
import type { PixelDiff } from "../../../src/shared/display/pixelDiff";
import type { RgbaImage } from "../../../src/shared/display/rgb565";
import { createPanelDiff, sendFrame } from "../../../src/shared/display/sendFrame";
import type { FrameLcd } from "../../../src/shared/display/sendFrame";
import { SendLoop, idleResend } from "../../../src/shared/display/sendLoop";
import type { TransferHistory, TransferRecord } from "../../../src/shared/display/transferHistory";

/** How a pipeline is set up (one per connection and frame size). */
export interface FramePipelineOptions {
  readonly lcd: FrameLcd & Pick<PanelDriver, "resend">;
  /** The frame size in the current orientation. */
  readonly width: number;
  readonly height: number;
  /** The transfers so far, for the status page (kept across connections). */
  readonly history: TransferHistory;
  /** The send loop gave up (fatal serial error, or too many retries): the connection is lost. */
  readonly onFatalError: (error: Error) => void;
  /** A transfer failed and is tried again (told once, until one succeeds). */
  readonly onRetry?: (error: Error, retry: number) => void;
  /** A frame of another size was dropped. */
  readonly onWrongSize?: (width: number, height: number) => void;
  /** The clock of the transfer times (`performance.now` and `Date.now` by default). */
  readonly now?: () => number;
  readonly wallClock?: () => number;
  /** The send loop's first retry delay (1 s like the exe; tests make it short). */
  readonly retryBaseDelayMs?: number;
  /** Debug log of every transfer (kind, rectangles, bytes, time): shows that only changed regions go out. */
  readonly log?: (message: string) => void;
}

/** The path of the frames of one connection to the panel. */
export class FramePipeline {
  private readonly options: FramePipelineOptions;
  private readonly converter: FrameConverter;
  private readonly diff: PixelDiff;
  private readonly loop: SendLoop;

  /** @param options the panel, frame size, history and loss callback */
  constructor(options: FramePipelineOptions) {
    this.options = options;
    const { lcd, width, height } = options;
    this.converter = createFrameConverter(lcd.capabilities.pixelFormat, width * height);
    this.diff = createPanelDiff(lcd.capabilities, width, height);
    this.loop = new SendLoop((frame) => this.transfer(frame), {
      onFatalError: options.onFatalError,
      ...idleResend(lcd),
      ...(options.onRetry ? { onRetry: options.onRetry } : {}),
      ...(options.retryBaseDelayMs === undefined ? {} : { retryBaseDelayMs: options.retryBaseDelayMs }),
    });
  }

  /**
   * Hand over a new frame; it replaces any frame that is still waiting.
   * @param image the frame, exactly the size of the pipeline
   */
  submit(image: RgbaImage): void {
    if (image.width !== this.options.width || image.height !== this.options.height) {
      this.options.onWrongSize?.(image.width, image.height);
      return;
    }
    this.loop.submit(this.converter.convert(image));
  }

  /** Forget what the panel shows: the next frame goes out in full (after a reset or a new orientation). */
  invalidate(): void {
    this.diff.invalidate();
  }

  /** @returns resolves once no frame is waiting or being sent */
  flush(): Promise<void> {
    return this.loop.flush();
  }

  /** Stop sending; a waiting frame is dropped, a running transfer finishes on its own. */
  stop(): void {
    this.loop.stop();
  }

  /** @returns whether a frame is being sent or waiting */
  get busy(): boolean {
    return this.loop.isBusy;
  }

  /**
   * Send the changed rectangles of a frame (the send loop calls this, one at a time).
   * @param frame the frame in the pixel format of the panel
   * @returns whether something was sent
   */
  private async transfer(frame: Uint8Array): Promise<boolean> {
    const sent = await sendFrame({
      lcd: this.options.lcd,
      diff: this.diff,
      frame,
      record: (record) => this.remember(record),
      // The page flashes the changed regions on its preview.
      onRegions: (areas) =>
        this.options.history.begin({ areas, frame: { w: this.options.width, h: this.options.height } }),
      now: this.options.now ?? (() => performance.now()),
      wallClock: this.options.wallClock ?? (() => Date.now()),
    });
    return sent !== null;
  }

  /**
   * Keep a transfer for the status page and log it.
   * @param record the transfer
   */
  private remember(record: TransferRecord): void {
    this.options.history.record(record);
    this.options.log?.(
      `Frame: ${record.kind}, ${record.rects} rectangle(s), ${record.bytes} bytes, ${Math.round(record.ms)} ms.`,
    );
  }
}
