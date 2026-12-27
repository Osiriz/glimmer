/**
 * The button against image retention in the settings dialog (D97): for one minute the panel gets full white and full
 * black pictures in turn (`RetentionRun`, shared with the server), then the content comes back. While it runs,
 * `renderDiff` sends nothing (sceneState.retentionRunning).
 */

import { RetentionRun } from "../../shared/display/imageRetention";
import { BYTES_PER_PIXEL } from "../../shared/display/panelDriver";
import { t } from "../../shared/i18n/translate";
import { connection } from "../connectionMachine";
import { logger, retentionBtn } from "../elements";
import { frameSize, renderDiff } from "../sceneCore";
import { sceneState } from "../sceneState";
import { state } from "../state";

const run = new RetentionRun({
  busy: () => state.sendLoop?.isBusy ?? true,
  fill: (white) => {
    const { w, h } = frameSize(state.currentOrientation);
    // In every pixel format all bits set is white, none is black.
    const bytes = w * h * BYTES_PER_PIXEL[state.capabilities.pixelFormat];
    state.sendLoop?.submit(new Uint8Array(bytes).fill(white ? 0xff : 0x00));
  },
  onFinished: () => end("finished"),
  onTick: () => {
    // A lost connection ends the run: the next connection starts with the content.
    if (state.lcd === null || connection.isConnecting || connection.isClosing) {
      end("ended with the connection");
      return;
    }
    retentionBtn.textContent = t("settings.retentionStop", { n: Math.ceil(run.remainingMs / 1000) });
  },
});

/**
 * End the run and give the panel back to the content.
 * @param reason why, for the log
 */
function end(reason: string): void {
  run.stop();
  sceneState.retentionRunning = false;
  retentionBtn.textContent = t("settings.retentionStart");
  // Marked as well: a picture that cannot go out right now is sent by the render loop.
  sceneState.frameDirty = true;
  renderDiff();
  logger.info(`Image retention: ${reason}.`);
}

/** Wire the button: a click starts the run, another one ends it early. */
export function wireImageRetention(): void {
  retentionBtn.addEventListener("click", () => {
    if (sceneState.retentionRunning) {
      end("stopped");
      return;
    }
    if (!state.lcd) return;
    logger.info("Image retention: started.");
    sceneState.retentionRunning = true;
    run.start();
  });
}
