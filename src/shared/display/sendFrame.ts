/**
 * Sends a frame to the panel: the pixel diff decides between the whole frame and the changed rectangles, and only
 * those are written. The app (renderer/sceneCore.ts) and the server (engine/framePipeline.ts) both send with it.
 */

import type { PanelCapabilities, PanelDriver } from "./panelDriver";
import { PixelDiff } from "./pixelDiff";
import type { TransferArea, TransferKind, TransferRecord } from "./transferHistory";

/** The part of a driver a frame is sent with. */
export type FrameLcd = Pick<PanelDriver, "capabilities" | "displayPilImage">;

/**
 * The diff for the pictures of a panel, with tiles (D26): changes far apart in the same rows stay separate rectangles
 * instead of one wide band.
 * @param capabilities what the panel can do
 * @param width the width of a frame
 * @param height the height of a frame
 * @returns a diff that knows nothing of the panel yet: the first frame goes out in full
 */
export function createPanelDiff(capabilities: PanelCapabilities, width: number, height: number): PixelDiff {
  const { pixelFormat, partial, rectOverheadBytes } = capabilities;
  return new PixelDiff(width, height, { merge: "tiles", pixelFormat, partial, rectOverheadBytes });
}

/** What {@link sendFrame} needs. */
export interface SendFrameOptions {
  readonly lcd: FrameLcd;
  /** What the panel shows; it moves on to the frame. */
  readonly diff: PixelDiff;
  /** The complete desired frame in the pixel format of the panel. */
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
  // The rectangle that is on its way: a failed attempt counts it as well.
  let pending = 0;
  const finish = (ended: TransferKind): TransferRecord => {
    const record: TransferRecord = {
      kind: ended,
      rects,
      bytes,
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
        pending = rect.pixels.byteLength + lcd.capabilities.rectOverheadBytes;
        bytes += await lcd.displayPilImage(rect.pixels, rect.x, rect.y, rect.w, rect.h);
        pending = 0;
      }
    }
  } catch (error) {
    // update() already moved the baseline: without this a retry of the same frame would find "no difference" and
    // send nothing, leaving the failed rectangles stale on the panel.
    diff.invalidate();
    bytes += pending;
    finish("failed");
    throw error;
  }
  return finish(kind);
}
