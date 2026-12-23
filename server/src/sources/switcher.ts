/**
 * The Content Source Switcher of the server: the exe's rotation (`shared/content/sourceSwitcher.ts`,
 * the same decisions) over the sources of the server. One timer, no polling: after the interval the next set-up source
 * in the order of the settings is shown. A rotation never runs while the display is not connected or a transfer is
 * still running (it checks again a few seconds later), never catches up after a late timer, and does nothing with
 * fewer than two set-up sources.
 *
 * A source that cannot be started is skipped: the one shown before stays, and the next turn goes on after it.
 */

import {
  decideSwitcherTick,
  nextSource,
  SWITCHER_WAIT_RECHECK_MS,
  switcherIntervalMs,
} from "../../../src/shared/content/sourceSwitcher";
import type { AppSettings, SwitcherSource } from "../../../src/shared/settings";
import type { DisplayState } from "../engine/connectionLifecycle";
import type { SourceControl } from "./sourceManager";
import { errorMessage } from "../../../src/shared/diagnostics/errorMessage";

/** What the switcher needs. */
export interface SwitcherOptions {
  readonly sources: SourceControl;
  /** The settings now: the switch, the interval and the order. */
  readonly settings: () => AppSettings;
  /** The display: connected, and busy with a transfer. */
  readonly display: { readonly state: DisplayState; readonly busy: boolean };
  readonly log: { info(message: string): void; warn(message: string): void };
  /** Called after the rotation put another source on the display. */
  readonly onSwitched: () => void;
}

/** A started switcher. */
export interface RunningSwitcher {
  /** Stop the timer; a switch that is running ends by itself. */
  stop(): void;
}

/**
 * Start the rotation. With the switcher turned off in the settings nothing is armed.
 * @param options the sources, settings, display and log
 * @returns the running switcher
 */
export function startSwitcher(options: SwitcherOptions): RunningSwitcher {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  // The source that could not be started at the last turn: the rotation goes on after it.
  let failed: SwitcherSource | null = null;
  // What the log said about each source that cannot be started, so that every round does not say it again.
  const reported = new Map<SwitcherSource, string>();

  /**
   * The source of the next turn.
   * @param order the order of the settings
   * @returns the source, or undefined when there is nothing to rotate
   */
  const pick = async (order: readonly SwitcherSource[]): Promise<SwitcherSource | undefined> => {
    const usable = await options.sources.usableModes();
    // With nothing shown, any mode counts as the current one that is not in the list.
    const current = options.sources.current ?? "test";
    const next = nextSource(order, usable, failed ?? current);
    // Back at the source that is shown anyway: go on from there.
    return next === current ? nextSource(order, usable, current) : next;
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
   * @returns resolves once the check is done
   */
  const tick = async (): Promise<void> => {
    const settings = options.settings();
    const decision = decideSwitcherTick({
      enabled: settings.switcherEnabled,
      suspended: false,
      connected: options.display.state === "connected",
      dialogOpen: false,
      transferBusy: options.display.busy,
    });
    if (decision === "off") return;
    if (decision === "wait") return arm(SWITCHER_WAIT_RECHECK_MS);
    let next: SwitcherSource | undefined;
    try {
      next = await pick(settings.switcherOrder);
      // Stopped while it waited: a source picked by hand must not be replaced.
      if (stopped) return;
      if (next !== undefined) {
        await options.sources.show(next);
        failed = null;
        reported.delete(next);
        options.log.info(`Switcher: showing ${next}.`);
        options.onSwitched();
      }
    } catch (error) {
      const reason = errorMessage(error);
      if (next === undefined) {
        options.log.warn(`Switcher: the next source could not be chosen (${reason}).`);
      } else {
        failed = next;
        if (reported.get(next) !== reason) {
          options.log.warn(`Switcher: ${next} could not be started (${reason}); it is skipped.`);
        }
        reported.set(next, reason);
      }
    }
    arm(switcherIntervalMs(options.settings().switcherIntervalMin));
  };

  if (options.settings().switcherEnabled) arm(switcherIntervalMs(options.settings().switcherIntervalMin));
  return {
    stop: () => {
      stopped = true;
      if (timer !== null) clearTimeout(timer);
    },
  };
}
