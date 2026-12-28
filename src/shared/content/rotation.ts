/**
 * The rotation of the Content Source Switcher, in the app and on the server. What it decides is in sourceSwitcher.ts.
 *
 * The rules (both run permanently and some sources sit behind rate limits):
 *  - One single timer, no polling. The interval is counted from the moment the new content is on the display (after the
 *    transfer), so a slow full frame does not eat into the time the user sees it.
 *  - Nothing is switched while no display is connected, while the user is setting something up or while a transfer is
 *    still running; the check repeats a few seconds later.
 *  - There is no catch-up: a late timer (sleep, a busy system) causes one switch, never several.
 *  - Sources that are not set up are skipped; with fewer than two usable ones nothing rotates.
 *  - A source that cannot be started is skipped, too: the one before stays, and the next turn goes on after it.
 *  - Leaving and entering a source is cheap: the polling services keep their last good answer (D25).
 */

import { errorMessage } from "../diagnostics/errorMessage";
import type { AppSettings, ScreenModeSetting, SwitcherSource } from "../settings";
import {
  decideSwitcherTick,
  nextSource,
  SWITCHER_SETTLE_MAX_MS,
  SWITCHER_SETTLE_MS,
  SWITCHER_WAIT_RECHECK_MS,
  switcherIntervalMs,
} from "./sourceSwitcher";
import type { SwitcherTickInput } from "./sourceSwitcher";

/** The settings of the rotation. */
export type RotationSettings = Pick<AppSettings, "switcherEnabled" | "switcherIntervalMin" | "switcherOrder">;

/** What the rotation needs. */
export interface RotationOptions {
  /** The settings now. */
  readonly settings: () => RotationSettings;
  /** Whether it may switch now. */
  readonly conditions: () => Omit<SwitcherTickInput, "enabled">;
  /** The modes that are set up. */
  readonly usable: () => readonly ScreenModeSetting[] | Promise<readonly ScreenModeSetting[]>;
  /** The mode on the display, null while none is. */
  readonly current: () => ScreenModeSetting | null;
  /**
   * Put a source on the display. When it cannot be started, the one before comes back and the promise rejects.
   * @returns false when something else took over meanwhile
   */
  readonly show: (source: SwitcherSource) => Promise<boolean>;
  /** Called after the rotation put another source on the display. */
  readonly onSwitched?: () => void;
  readonly log: Record<"info" | "warn", (message: string) => void>;
}

/** A started rotation. */
export interface RunningRotation {
  /** Stop the timer; a switch that is running ends by itself. */
  stop(): void;
}

/**
 * Start the rotation. Nothing is armed while it is turned off or suspended.
 * @param options the settings, the sources and the log
 * @returns the running rotation
 */
export function startRotation(options: RotationOptions): RunningRotation {
  const { settings, conditions, log } = options;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  // The source that could not be started at the last turn: the rotation goes on after it.
  let failed: SwitcherSource | null = null;
  // What the log said about each source that cannot be started, so that every round does not say it again.
  const reported = new Map<SwitcherSource, string>();

  /**
   * The source of the next turn.
   * @returns the source, or undefined when there is nothing to rotate
   */
  const pick = async (): Promise<SwitcherSource | undefined> => {
    const usable = await options.usable();
    const { switcherOrder } = settings();
    // With nothing shown, any mode counts as the current one that is not in the list.
    const current = options.current() ?? "test";
    const next = nextSource(switcherOrder, usable, failed ?? current);
    // Back at the source that is shown anyway: go on from there.
    return next === current ? nextSource(switcherOrder, usable, current) : next;
  };

  /**
   * Wait with the one timer: a rotation that is stopped meanwhile never comes back from here.
   * @param ms how long
   * @returns resolves after that time
   */
  const pause = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      timer = setTimeout(resolve, ms);
    });

  /** Wait until the new content is on the display: a moment for its page, then the transfer (a stuck one cannot stop the rotation). */
  const settle = async (): Promise<void> => {
    await pause(SWITCHER_SETTLE_MS);
    const deadline = performance.now() + SWITCHER_SETTLE_MAX_MS;
    while (conditions().transferBusy && performance.now() < deadline) await pause(1000);
  };

  /**
   * Put the next source on the display.
   * @param next the source
   */
  const turn = async (next: SwitcherSource): Promise<void> => {
    try {
      if (!(await options.show(next))) return;
    } catch (error) {
      failed = next;
      const reason = errorMessage(error);
      if (reported.get(next) !== reason) {
        log.warn(`Content Source Switcher: ${next} could not be started (${reason}); it is skipped.`);
      }
      reported.set(next, reason);
      return;
    }
    failed = null;
    reported.delete(next);
    log.info(`Content Source Switcher: showing ${next}.`);
    options.onSwitched?.();
    if (!stopped) await settle();
  };

  /**
   * Arm the timer once.
   * @param delayMs the time until the next check
   */
  const arm = (delayMs: number): void => {
    if (!stopped) timer = setTimeout(() => void tick(), delayMs);
  };

  /**
   * The timer fired: switch when allowed, and arm the next check.
   * @returns resolves once the next check is armed
   */
  const tick = async (): Promise<void> => {
    const decision = decideSwitcherTick({ enabled: settings().switcherEnabled, ...conditions() });
    if (decision === "off") return;
    if (decision === "wait") return arm(SWITCHER_WAIT_RECHECK_MS);
    try {
      const next = await pick();
      // Stopped while it waited: a source picked by hand must not be replaced.
      if (next !== undefined && !stopped) await turn(next);
    } catch (error) {
      log.warn(`Content Source Switcher: the next source could not be chosen (${errorMessage(error)}).`);
    }
    arm(switcherIntervalMs(settings().switcherIntervalMin));
  };

  if (settings().switcherEnabled && !conditions().suspended) {
    arm(switcherIntervalMs(settings().switcherIntervalMin));
  }
  return {
    stop: () => {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
