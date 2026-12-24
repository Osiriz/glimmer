/**
 * SendLoop: frame-dropping transfer loop for the smart screen.
 *
 * The draw side produces a new frame (up to) once per second; the serial
 * transfer is much slower (a full 320x480 frame takes seconds at 115200
 * baud). If every frame were queued, the pipeline would build up unbounded
 * backlog under load. SendLoop keeps only the *latest* frame: while a
 * transfer runs, newer frames replace the pending one, so the display always
 * converges on the newest content and the queue length stays <= 1.
 *
 * Error handling:
 * - Transient errors (classifySerialError) are retried up to maxRetries
 *   with exponential backoff — a single bad write must not kill the loop.
 * - Fatal errors (USB unplug, port closed) stop the loop and are reported
 *   through the onFatalError callback so the ConnectionManager can reconnect.
 *
 * The transfer function and clock are injected so the module is fully
 * unit-testable in Node without a browser/Electron runtime.
 */

import { FatalSerialError, classifySerialError } from "./serialErrors";

export interface SendLoopOptions {
  /** Max consecutive transient retries before giving up (default 3). */
  maxRetries?: number;
  /** Base delay in ms for exponential backoff (default 1000). */
  retryBaseDelayMs?: number;
  /** Called when the loop gives up (fatal error or retries exhausted) so the
   *  owner can tear down the transport and reconnect. */
  onFatalError?: (error: Error) => void;
  /** Called before a retry with the error and the number of the retry; 1 starts a new series, a success ends it. */
  onRetry?: (error: Error, retry: number) => void;
}

/** The injected transfer: sends one frame to the device and resolves when done. */
export type FrameTransfer = (frame: Uint8Array) => Promise<void>;

/**
 * Frame-dropping transfer loop: keeps only the newest frame while a transfer
 * is running, retries transient errors with backoff and stops on fatal errors.
 */
export class SendLoop {
  private readonly transfer: FrameTransfer;
  private latest: Uint8Array | null = null;
  private sending = false;
  private stopped = false;
  private retries = 0;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs: number;
  private readonly onFatalError: ((error: Error) => void) | undefined;
  private readonly onRetry: ((error: Error, retry: number) => void) | undefined;

  constructor(transfer: FrameTransfer, options: SendLoopOptions = {}) {
    this.transfer = transfer;
    this.maxRetries = options.maxRetries ?? 3;
    this.retryBaseDelayMs = options.retryBaseDelayMs ?? 1000;
    this.onFatalError = options.onFatalError;
    this.onRetry = options.onRetry;
  }

  /**
   * Submit the newest frame. If a transfer is already running, the frame
   * replaces the pending one (if any) — the newest always wins.
   * @param frame the RGB565 frame bytes to transfer
   */
  submit(frame: Uint8Array): void {
    if (this.stopped) return;
    this.latest = frame;
    if (!this.sending) void this.pump();
  }

  /** Stop the loop. In-flight transfers finish; no new frames are accepted. */
  stop(): void {
    this.stopped = true;
    this.latest = null;
  }

  /**
   * Resolve when the loop is idle: no transfer running and no pending frame.
   * Useful before a clean shutdown to guarantee the last frame hit the wire.
   * @returns a promise that resolves once the loop is idle
   */
  async flush(): Promise<void> {
    while (this.sending || this.latest !== null) {
      await sleep(5);
    }
  }

  /** Number of queued frames (0 or 1 by construction).
   *  @returns the current queue depth */
  get queueDepth(): number {
    return this.latest === null ? 0 : 1;
  }

  /** True while a transfer runs or a frame waits for one (non-blocking counterpart of flush()).
   *  @returns whether the loop is busy */
  get isBusy(): boolean {
    return this.sending || this.latest !== null;
  }

  private async pump(): Promise<void> {
    this.sending = true;
    try {
      while (!this.stopped) {
        const frame = this.latest;
        if (frame === null) break;
        this.latest = null;
        try {
          await this.transfer(frame);
          this.retries = 0;
        } catch (error) {
          const classified = classifySerialError(error);
          if (classified instanceof FatalSerialError || this.retries >= this.maxRetries) {
            this.stopped = true;
            this.latest = null;
            this.onFatalError?.(classified);
            return;
          }
          this.retries++;
          this.onRetry?.(classified, this.retries);
          // Stopped meanwhile: nothing is sent any more, and flush() must not wait for the backoff.
          if (this.stopped) return;
          // Retry *this* frame after backoff, unless a newer frame arrived
          // meanwhile (the newest content wins; the failed one is dropped).
          this.latest ??= frame;
          await sleep(this.retryBaseDelayMs * 2 ** (this.retries - 1));
        }
      }
    } finally {
      this.sending = false;
    }
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
