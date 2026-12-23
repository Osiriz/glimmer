/**
 * The button against image retention in the settings dialog (D97): for one minute the panel gets full white and full
 * black pictures in turn, then the content comes back. While it runs, `renderDiff` sends nothing (state.retentionRunning).
 */

import { t } from "../../shared/i18n/translate";
import { connection } from "../connectionMachine";
import { logger, retentionBtn } from "../elements";
import { frameSize, renderDiff } from "../sceneCore";
import { state } from "../state";

/** How long the pictures alternate. */
export const RETENTION_DURATION_MS = 60_000;

/**
 * How often the countdown is updated and the next picture is sent if the last one is through. A full picture takes about
 * 2 s on the panel; on a faster link this keeps the flashing at one white picture per second.
 */
export const RETENTION_TICK_MS = 500;

let timer: ReturnType<typeof setInterval> | undefined;
let endsAt = 0;
let nextIsWhite = true;

/** End the run and give the panel back to the content. */
function stop(): void {
  clearInterval(timer);
  state.retentionRunning = false;
  retentionBtn.textContent = t("settings.retentionStart");
  // Marked as well: a picture that cannot go out right now is sent by the render loop.
  state.websiteFrameDirty = true;
  renderDiff();
}

/** Update the countdown and send the next picture once the last one is on the panel. */
function tick(): void {
  const remaining = endsAt - performance.now();
  // A lost connection ends the run: the next connection starts with the content.
  const connected = state.lcd !== null && !connection.isConnecting && !connection.isClosing;
  if (remaining <= 0 || !connected) {
    stop();
    logger.info(connected ? "Image retention: finished." : "Image retention: ended with the connection.");
    return;
  }
  retentionBtn.textContent = t("settings.retentionStop", { n: Math.ceil(remaining / 1000) });
  if (!state.sendLoop || state.sendLoop.isBusy) return;
  const { w, h } = frameSize(state.currentOrientation);
  // RGB565: all bits set is white, none is black. Not darkened by the dark mode, the full contrast is the point.
  state.sendLoop.submit(new Uint8Array(w * h * 2).fill(nextIsWhite ? 0xff : 0x00));
  nextIsWhite = !nextIsWhite;
}

/** Wire the button: a click starts the run, another one ends it early. */
export function wireImageRetention(): void {
  retentionBtn.addEventListener("click", () => {
    if (state.retentionRunning) {
      stop();
      logger.info("Image retention: stopped.");
      return;
    }
    if (!state.lcd) return;
    logger.info("Image retention: started.");
    state.retentionRunning = true;
    nextIsWhite = true;
    endsAt = performance.now() + RETENTION_DURATION_MS;
    timer = setInterval(tick, RETENTION_TICK_MS);
    tick();
  });
}
