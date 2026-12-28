/**
 * Content Source Switcher of the app: rotates the display through the content sources the user picked in the settings
 * dialog, in the order of the badges. The rotation itself is shared with the server (shared/content/rotation.ts); here is
 * what it has to respect in the window. While media plays and the Media Player priority is on, it stands still (no
 * timer); the priority restarts it when the playback ended.
 */

import { startRotation } from "../shared/content/rotation";
import type { RunningRotation } from "../shared/content/rotation";
import type { ScreenModeSetting } from "../shared/settings";
import { mediaplayerState } from "../sources/mediaplayer/options/state";
import { logger, settingsDialog } from "./elements";
import { state } from "./state";
import { switcherState } from "./switcherState";
import { getAvailableModes } from "./trayModes";
import { websiteState } from "./websiteState";

let rotation: RunningRotation | null = null;
let show: ((mode: ScreenModeSetting) => Promise<boolean>) | null = null;

/**
 * Start the countdown again with the current settings, or stop it when the switcher is off.
 * Called whenever the user changes the switcher settings or switches the content by hand.
 */
export function restartSourceSwitcher(): void {
  rotation?.stop();
  rotation = null;
  if (show === null) return;
  rotation = startRotation({
    settings: () => ({
      switcherEnabled: switcherState.enabled,
      switcherIntervalMin: switcherState.intervalMin,
      switcherOrder: switcherState.order,
    }),
    conditions: () => ({
      suspended: mediaplayerState.priority && mediaplayerState.playing,
      connected: state.lcd !== null,
      dialogOpen: settingsDialog.open || websiteState.setupOpen || state.editorOpen,
      transferBusy: state.sendLoop?.isBusy ?? false,
    }),
    usable: getAvailableModes,
    current: () => state.screenMode,
    show,
    log: logger,
  });
}

/**
 * Connect the switcher to the mode switch.
 * @param rotateTo switches to a mode and starts its content; the one before comes back when that fails
 */
export function wireSourceSwitcher(rotateTo: (mode: ScreenModeSetting) => Promise<boolean>): void {
  show = rotateTo;
  // Closing the dialog ends a configuration session: count the interval from here.
  settingsDialog.addEventListener("close", restartSourceSwitcher);
}
