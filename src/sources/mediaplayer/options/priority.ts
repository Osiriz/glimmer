/**
 * Media Player priority (renderer side): while media plays, the display shows the Media Player card
 * whatever else is selected or rotating, and the previous content comes back when the playback ended.
 *
 * The main process listens to the Windows media sessions while the option is on and says when media
 * starts and when it stopped; there is no polling here. What happens on
 * such a message, and when it must wait (no display; settings dialog, website setup window or the editor of a source open), is decided in
 * ../priority.ts. The rotation of the Content Source Switcher stands still while the
 * priority holds the display (sourceSwitcher.ts) and starts counting again afterwards.
 */

import { logger, settingsDialog } from "../../../renderer/elements";
import { mediaplayer } from "./bridge";
import { mediaplayerPriorityCheckbox } from "./elements";
import { PRIORITY_IDLE, stepPriority } from "../priority";
import type { ScreenModeSetting } from "../../../shared/settings";
import { saveSettings } from "../../../renderer/settings";
import { restartSourceSwitcher } from "../../../renderer/sourceSwitcher";
import { websiteState } from "../../../renderer/websiteState";
import { state } from "../../../renderer/state";
import { mediaplayerState } from "./state";

let priority = PRIORITY_IDLE;
let activate: ((mode: ScreenModeSetting) => Promise<void>) | null = null;

/**
 * Switch the display when the priority says so. Call it whenever one of its conditions changed:
 * the option, the playback, the display connection, the settings dialog or the website setup window.
 */
export function applyMediaplayerPriority(): void {
  const step = stepPriority(priority, {
    enabled: mediaplayerState.priority,
    playing: mediaplayerState.playing,
    ready: state.lcd !== null && !settingsDialog.open && !websiteState.setupOpen && !state.editorOpen,
    mode: state.screenMode,
  });
  priority = step.state;
  const target = step.switchTo;
  if (target === null || activate === null) return;
  logger.info(`Media Player priority: switching to ${target}.`);
  activate(target).catch((error: unknown) => logger.warn(`Media Player priority: switch failed: ${error}`));
}

/** Show the saved option in the Media Player form and tell the main process whether to listen (call after the settings were restored). */
export function showMediaplayerPriority(): void {
  mediaplayerPriorityCheckbox.checked = mediaplayerState.priority;
  mediaplayer.watch(mediaplayerState.priority);
}

/**
 * Wire the checkbox, the playback messages of the main process and the settings dialog.
 * @param activateMode switches to a mode and starts its content (the same path as the tray menu)
 */
export function wireMediaplayerPriority(activateMode: (mode: ScreenModeSetting) => Promise<void>): void {
  activate = activateMode;

  mediaplayerPriorityCheckbox.addEventListener("change", () => {
    mediaplayerState.priority = mediaplayerPriorityCheckbox.checked;
    // The main process answers a "watch" with the current state, so an old "playing" must not linger.
    mediaplayerState.playing = false;
    saveSettings();
    mediaplayer.watch(mediaplayerState.priority);
    applyMediaplayerPriority();
    restartSourceSwitcher();
    logger.info(`Media Player priority turned ${mediaplayerState.priority ? "on" : "off"}.`);
  });

  mediaplayer.onPlaying((playing) => {
    mediaplayerState.playing = playing;
    applyMediaplayerPriority();
    // The rotation stands still while media plays and counts again from the end of the playback.
    restartSourceSwitcher();
  });

  // Nothing is switched while the dialog is open: catch up when it closes.
  settingsDialog.addEventListener("close", applyMediaplayerPriority);
}
