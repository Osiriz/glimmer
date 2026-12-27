/** The picture for the display and what is known about the last one that was sent (scene.ts, sceneCore.ts). */

import type { FrameConverter } from "../shared/display/frameConverter";
import type { PixelDiff } from "../shared/display/pixelDiff";
import { TransferHistory } from "../shared/display/transferHistory";

export interface SceneState {
  /**
   * The offscreen scene: the one picture that is sent to the display and, only while the window is visible, drawn into
   * the preview. So the tray can keep the display up to date without touching the visible canvas.
   */
  canvas: HTMLCanvasElement | null;
  context: CanvasRenderingContext2D | null;
  /** Static background of the test pattern (grid, rulers, colour swatches), drawn once and reused. */
  background: HTMLCanvasElement | null;
  /** The last frame sent to the display. */
  pixelDiff: PixelDiff | null;
  /** Converts a picture into the pixel format of the panel. Sized for one frame of the display (the same pixel count in
   *  both orientations), so that not every frame allocates its own buffer. */
  converter: FrameConverter | null;
  /**
   * A new picture (a captured page or card, a gallery image) waits to be sent by renderDiff(). Unchanged pages never
   * reach the renderer, so sendChangedFrame() only reads the scene back when this is set.
   */
  frameDirty: boolean;
  /** A captured page was drawn since the scene was last prepared. Until then the scene is a black placeholder, which must
   *  never reach the display. */
  viewFrameDrawn: boolean;
  /** Until when no frame goes to the panel (performance.now() time, monotonic): after a switch the page needs a moment to
   *  render completely (see holdDeviceFrames). */
  holdUntil: number;
  /** The white and black pictures against image retention are running (controls/imageRetention.ts): no content is sent. */
  retentionRunning: boolean;
  /** Whether the last frame captured for the panel was darkened by the dark mode. */
  darkShown: boolean;
  lastDiffLog: number;
  /** The last transfers to the display (kind, size, duration), shown in the transfer chart. */
  transferHistory: TransferHistory;
}

export const sceneState: SceneState = {
  canvas: null,
  context: null,
  background: null,
  pixelDiff: null,
  converter: null,
  frameDirty: false,
  viewFrameDrawn: false,
  holdUntil: 0,
  retentionRunning: false,
  darkShown: false,
  lastDiffLog: 0,
  transferHistory: new TransferHistory(),
};
