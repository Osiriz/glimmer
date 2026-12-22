/**
 * Sends a frame to the panel: the pixel diff decides between the whole frame and the changed rectangles, and only
 * those are written. The app (renderer/sceneCore.ts) and the server (engine/framePipeline.ts) both send with it.
 */

import type { PixelDiff, PixelDiffOptions } from "./pixelDiff";
import { COMMAND_HEADER_BYTES } from "./transferHistory";
import type { TransferArea, TransferKind, TransferRecord } from "./transferHistory";

/** Tiles (D26): changes far apart in the same rows stay separate rectangles instead of one wide band. */
export const DISPLAY_DIFF_OPTIONS = { merge: "tiles" } as const satisfies PixelDiffOptions;

/** The part of `LcdCommRevA` a frame is sent with. */
export interface FrameLcd {
  displayPilImage(rgb565: Uint8Array, x: number, y: number, width: number, height: number): Promise<void>;
}

/** What {@link sendFrame} needs. */
export interface SendFrameOptions {
  readonly lcd: FrameLcd;
  /** What the panel shows; it moves on to the frame. */
  readonly diff: PixelDiff;
  /** The complete desired frame as RGB565 bytes. */
  readonly frame: Uint8Array;
  /** Gets every transfer when it has ended, a failed one too. */
  readonly record: (record: TransferRecord) => void;
  /** Gets the changed regions (not a full frame) before the slow writes start. */
  readonly onRegions?: (areas: readonly TransferArea[]) => void;
  /** A monotonic clock for the duration. */
  readonly now: () => number;
  /** The time of day of the record. */
  readonly wallClock: () => number;
}

/**
 * Send what changed since the last frame. One call at a time (the send loop takes care of that).
 * @param options the panel, the diff, the frame and who wants to know about the transfer
 * @returns the transfer, null when nothing changed
 * @throws whatever the panel throws; the diff then forgets what the panel shows, so a retry sends the whole frame
 */
export async function sendFrame(options: SendFrameOptions): Promise<TransferRecord | null> {
  const { lcd, diff, now } = options;
  const commands = diff.update(options.frame);
  if (commands.length === 0) return null;
  const started = now();
  let kind: TransferKind = "region";
  let rects = 0;
  let bytes = 0;
  // The pixels plus the header of every rectangle started so far.
  const finish = (ended: TransferKind): TransferRecord => {
    const record: TransferRecord = {
      kind: ended,
      rects,
      bytes: bytes + rects * COMMAND_HEADER_BYTES,
      ms: now() - started,
      at: options.wallClock(),
    };
    options.record(record);
    return record;
  };
  try {
    // Inside the try: a failing listener also has to invalidate the baseline that update() has already moved.
    for (const command of commands) {
      if (command.type === "region")
        options.onRegions?.(command.rects.map(({ x, y, w, h }) => ({ x, y, w, h })));
    }
    for (const command of commands) {
      if (command.type === "full") kind = "full";
      for (const rect of command.type === "full" ? [command.rectangle] : command.rects) {
        rects++;
        bytes += rect.rgb565.byteLength;
        await lcd.displayPilImage(rect.rgb565, rect.x, rect.y, rect.w, rect.h);
      }
    }
  } catch (error) {
    // update() already moved the baseline: without this a retry of the same frame would find "no difference" and
    // send nothing, leaving the failed rectangles stale on the panel.
    diff.invalidate();
    finish("failed");
    throw error;
  }
  return finish(kind);
}
