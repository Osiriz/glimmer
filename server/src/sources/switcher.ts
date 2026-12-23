/**
 * The Content Source Switcher of the server: the exe's rotation (`shared/content/sourceSwitcher.ts`,
 * the same decisions) over the sources of the server. One timer, no polling: after the interval the next set-up source
 * in the order of the settings is shown. A rotation never runs while the display is not connected or a transfer is
 * still running (it checks again a few seconds later), never catches up after a late timer, and does nothing with
 * fewer than two set-up sources.
 *
 * A source that cannot be started is skipped until the next turn; the one shown before stays.
 */

import {
  decideSwitcherTick,
  nextSource,
  SWITCHER_WAIT_RECHECK_MS,
  switcherIntervalMs,
} from "../../../src/shared/content/sourceSwitcher";
import type { AppSettings } from "../../../src/shared/settings";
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
    try {
      const next = nextSource(
        settings.switcherOrder,
        await options.sources.usableModes(),
        // With nothing shown, any mode counts as the current one that is not in the list.
        options.sources.current ?? "test",
      );
      // Stopped while it waited: a source picked by hand must not be replaced.
      if (stopped) return;
      if (next !== undefined) {
        await options.sources.show(next);
        options.log.info(`Switcher: showing ${next}.`);
        options.onSwitched();
      }
    } catch (error) {
      options.log.warn(`Switcher: the next source could not be started (${errorMessage(error)}).`);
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
