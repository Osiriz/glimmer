/**
 * Content Source Switcher (renderer side): rotates the display through the content sources the
 * user picked in the settings dialog, in the order of the badges.
 *
 * Resource rules (the app runs permanently and some sources sit behind rate limits):
 *  - One single timer, no polling and no animation. The interval is counted from the moment the
 *    new content is on the display (after the frame transfer), so a slow full frame does not eat
 *    into the time the user sees it.
 *  - Nothing is switched while no display is connected, while the settings dialog or the website's
 *    setup window is open or while a transfer is still running; the check simply repeats a few
 *    seconds later.
 *  - There is no catch-up: a late timer (sleep, busy system) causes one switch, never several.
 *  - Sources that are not set up are skipped; with fewer than two usable sources nothing rotates.
 *  - While media plays and the Media Player priority is on, the rotation stands still (no timer);
 *    the priority restarts it when the playback ended.
 *  - Leaving and re-entering a source is cheap in the main process: the polling services keep
 *    their last good response (see D25), so a rotation never asks an API more often than the
 *    normal permanent mode would.
 */

import { isViewOpen } from "./activeView";
import { logger, settingsDialog } from "./elements";
import {
  decideSwitcherTick,
  nextSource,
  SWITCHER_SETTLE_MAX_MS,
  SWITCHER_WAIT_RECHECK_MS,
  switcherIntervalMs,
} from "../shared/content/sourceSwitcher";
import type { ScreenModeSetting } from "../shared/settings";
import { isViewMode } from "./screenModeView";
import { switcherState } from "./switcherState";
import { websiteState } from "./websiteState";
import { state } from "./state";
import { getAvailableModes } from "./trayModes";
import { VIEW_SETTLE_MS } from "./website";
import { mediaplayerState } from "../sources/mediaplayer/options/state";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let timer: ReturnType<typeof setTimeout> | null = null;
/** Bumped by every restart, so a switch that was running while the user changed something ends quietly. */
let generation = 0;
let activate: ((mode: ScreenModeSetting) => Promise<void>) | null = null;

/**
 * Arm the timer once.
 * @param delayMs time until the next check
 */
function arm(delayMs: number): void {
  const mine = generation;
  timer = setTimeout(() => void tick(mine), delayMs);
}

/**
 * Whether the Media Player priority holds the display (the option is on and media plays): the
 * rotation stands still meanwhile. The priority restarts the switcher when either changes.
 * @returns true while the rotation is suspended
 */
function isSuspended(): boolean {
  return mediaplayerState.priority && mediaplayerState.playing;
}

/**
 * Whether no restart happened since the given generation was armed.
 * @param mine the generation to check
 * @returns true while that generation is still the current one
 */
function isCurrent(mine: number): boolean {
  return mine === generation;
}

/**
 * Wait until the content that was just switched to is on the display: the view settle time plus
 * the running transfer (bounded, so a stuck link cannot freeze the rotation).
 * @param mine the generation this wait belongs to
 */
async function waitUntilShown(mine: number): Promise<void> {
  await sleep(VIEW_SETTLE_MS + 1000);
  const deadline = performance.now() + SWITCHER_SETTLE_MAX_MS;
  while (isCurrent(mine) && state.sendLoop?.isBusy && performance.now() < deadline) await sleep(1000);
}

/**
 * The timer fired: switch to the next source when allowed.
 * @param mine the generation that armed the timer (a restart clears the timer, so it is always current here)
 */
async function tick(mine: number): Promise<void> {
  timer = null;
  const decision = decideSwitcherTick({
    enabled: switcherState.enabled,
    suspended: isSuspended(),
    connected: state.lcd !== null,
    dialogOpen: settingsDialog.open || websiteState.setupOpen || state.editorOpen,
    transferBusy: state.sendLoop?.isBusy ?? false,
  });
  if (decision === "off") return;
  if (decision === "wait") {
    arm(SWITCHER_WAIT_RECHECK_MS);
    return;
  }
  const target = nextSource(switcherState.order, getAvailableModes(), state.screenMode);
  if (target !== undefined && activate !== null) {
    try {
      await activate(target);
      // A page or card that cannot be started reports that itself; the rotation goes on.
      const started = !isViewMode(target) || isViewOpen();
      logger.info(
        started
          ? `Content Source Switcher: switched to ${target}.`
          : `Content Source Switcher: ${target} could not be started.`,
      );
      await waitUntilShown(mine);
    } catch (error) {
      logger.warn(`Content Source Switcher: switch failed: ${error}`);
    }
  }
  // The user changed something meanwhile: the restart already armed the next timer.
  if (mine !== generation) return;
  arm(switcherIntervalMs(switcherState.intervalMin));
}

/**
 * Start the countdown again with the current settings, or stop it when the switcher is off.
 * Called whenever the user changes the switcher settings or switches the content by hand.
 */
export function restartSourceSwitcher(): void {
  generation++;
  if (timer !== null) clearTimeout(timer);
  timer = null;
  if (switcherState.enabled && !isSuspended()) arm(switcherIntervalMs(switcherState.intervalMin));
}

/**
 * Connect the switcher to the mode switch and start it from the restored settings.
 * @param activateMode switches to a mode and starts its content (the same path as the tray menu)
 */
export function wireSourceSwitcher(activateMode: (mode: ScreenModeSetting) => Promise<void>): void {
  activate = activateMode;
  // Closing the dialog ends a configuration session: count the interval from here.
  settingsDialog.addEventListener("close", restartSourceSwitcher);
}
