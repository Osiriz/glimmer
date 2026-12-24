/**
 * What is on the display while the server runs: the sources, the Content Source Switcher and the colour cycle. The API
 * and the content controller get it before the sources exist (they need Chromium, which starts after the HTTP server),
 * so until {@link ContentRuntime.start} it answers that nothing is shown and nothing can be started.
 */

import { errorMessage } from "../../../src/shared/diagnostics/errorMessage";
import { t } from "../../../src/shared/i18n/translate";
import type { AppSettings } from "../../../src/shared/settings";
import { startColorCycle, withShownColors } from "./colorCycle";
import type { RunningColorCycle } from "./colorCycle";
import { SourceManager } from "./sourceManager";
import type { ManagedSource, SourceControl } from "./sourceManager";
import { availableModes } from "./sourceTable";
import type { ServerScreenMode } from "./sourceTable";
import { startSwitcher } from "./switcher";
import type { RunningSwitcher, SwitcherOptions } from "./switcher";

/** What the content needs from the server. */
export interface ContentRuntimeOptions {
  /** The settings now. */
  readonly settings: () => AppSettings;
  /** The display, for the switcher. */
  readonly display: SwitcherOptions["display"];
  /** The time now, in milliseconds since 1970, for the colour cycle. */
  readonly wallClock: () => number;
  /** Called when the source on the display changed without a request: after the start and by the rotation. */
  readonly onSwitched: () => void;
  readonly log: Record<"info" | "warn" | "error", (message: string) => void>;
}

/** The sources and the two timers that change what they show. */
export class ContentRuntime implements SourceControl {
  private readonly options: ContentRuntimeOptions;
  private manager: SourceManager | null = null;
  private switcher: RunningSwitcher | null = null;
  private colorCycle: RunningColorCycle | null = null;
  /** Set for good by {@link stop}: nothing is started any more. */
  private stopped = false;

  /** @param options the settings, the display, the clock and the log */
  constructor(options: ContentRuntimeOptions) {
    this.options = options;
  }

  /** @returns whether the sources exist (they do not when the browser could not start) */
  get running(): boolean {
    return this.manager !== null;
  }

  /** @returns the mode on the display, null while none is */
  get current(): ServerScreenMode | null {
    return this.manager?.current ?? null;
  }

  /**
   * Which sources are set up.
   * @returns the modes; none while the sources do not run
   */
  async usableModes(): Promise<ServerScreenMode[]> {
    return this.manager ? this.manager.usableModes() : [];
  }

  /**
   * Put a source on the display.
   * @param mode the source
   * @throws Error when the sources do not run or this one cannot start
   */
  async show(mode: ServerScreenMode): Promise<void> {
    if (!this.manager) throw new Error(t("web.error.sourcesNotRunning"));
    await this.manager.show(mode);
  }

  /**
   * Take over the sources, show the one of the settings and start the switcher and the colour cycle.
   * @param sources the sources in menu order
   * @throws Error when not even the clock can be shown
   */
  async start(sources: ReadonlyMap<ServerScreenMode, ManagedSource>): Promise<void> {
    if (this.stopped) return;
    const { settings, wallClock, log, onSwitched } = this.options;
    // The sources read the app colours of the moment: with the colour cycle on, not the ones the user picked.
    this.manager = new SourceManager({
      sources,
      settings: () => withShownColors(settings(), wallClock()),
      log,
    });
    await this.showFirst(this.manager);
    this.restartSwitcher();
    this.restartColorCycle();
    onSwitched();
  }

  /** Draw the content again at the new size of the display; sources that start later read it themselves. */
  async redraw(): Promise<void> {
    if (this.stopped) return;
    try {
      await this.manager?.redraw();
    } catch (error) {
      this.options.log.warn(`The content could not be drawn again (${errorMessage(error)}).`);
    }
  }

  /** Stop the rotation until {@link restartSwitcher}. */
  stopSwitcher(): void {
    this.switcher?.stop();
  }

  /** Start the rotation again with the settings now (the old one stops); without sources there is none. */
  restartSwitcher(): void {
    const { settings, display, log, onSwitched } = this.options;
    this.stopSwitcher();
    this.switcher =
      this.manager && !this.stopped
        ? startSwitcher({ sources: this.manager, settings, display, log, onSwitched })
        : null;
  }

  /** Start the colour cycle again with the settings now (the old one stops). */
  restartColorCycle(): void {
    const { settings, wallClock } = this.options;
    this.colorCycle?.stop();
    if (this.stopped) return;
    this.colorCycle = startColorCycle({
      settings,
      restyle: () => this.manager?.restyle(),
      now: wallClock,
    });
  }

  /**
   * End the timers and every source.
   * @returns resolves once every source has ended
   */
  async stop(): Promise<void> {
    this.stopped = true;
    this.stopSwitcher();
    this.colorCycle?.stop();
    await this.manager?.stop();
  }

  /**
   * Put the source of the settings on the display. A mode the server does not offer, or one that cannot start (no key,
   * an invalid address), is replaced by the clock; the log says why.
   * @param manager the sources
   */
  private async showFirst(manager: SourceManager): Promise<void> {
    const { settings, log } = this.options;
    const mode = settings().screenMode as ServerScreenMode;
    if (!availableModes().includes(mode)) {
      log.info(`"${mode}" is not offered; the clock is shown instead.`);
    } else {
      try {
        await manager.show(mode);
        return;
      } catch (error) {
        log.error(
          `The ${mode} source could not be started (${errorMessage(error)}); the clock is shown instead.`,
        );
      }
    }
    if (!this.stopped) await manager.show("clock");
  }
}
