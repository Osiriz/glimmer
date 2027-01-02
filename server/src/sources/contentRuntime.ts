/**
 * What is on the display while the server runs: the sources, the Content Source Switcher and the colour cycle. The API
 * and the content controller get it before the sources exist (they need Chromium, which starts after the HTTP server),
 * so until {@link ContentRuntime.start} it answers that nothing is shown and nothing can be started.
 */

import { startRotation } from "../../../src/shared/content/rotation";
import type { RunningRotation } from "../../../src/shared/content/rotation";
import { WebsiteRetry } from "../../../src/shared/content/websiteRetry";
import { errorMessage } from "../../../src/shared/diagnostics/errorMessage";
import { t } from "../../../src/shared/i18n/translate";
import { sourceOf } from "../../../src/shared/settings";
import type { AppSettings } from "../../../src/shared/settings";
import type { DisplayState } from "../engine/connectionLifecycle";
import { startColorCycle, withShownColors } from "./colorCycle";
import type { RunningColorCycle } from "./colorCycle";
import { SourceManager } from "./sourceManager";
import type { ManagedSource, SourceControl } from "./sourceManager";
import { availableSources } from "./sourceTable";
import type { ServerScreenMode, ServerSource } from "./sourceTable";
import type { RemoteState } from "./websiteSetup";

/** What the content needs from the server. */
export interface ContentRuntimeOptions {
  /** The settings now. */
  readonly settings: () => AppSettings;
  /** The display: connected and busy for the switcher, and its LEDs for the colour cycle. */
  readonly display: {
    readonly state: DisplayState;
    readonly busy: boolean;
    applyLeds(): Promise<void>;
  };
  /** The time now, in milliseconds since 1970, for the colour cycle. */
  readonly wallClock: () => number;
  /** Called when the source on the display changed without a request: after the start, by the rotation and by a webpage that loads after all. */
  readonly onSwitched: () => void;
  readonly log: Record<"info" | "notice" | "warn" | "error", (message: string) => void>;
}

/** The sources and the timers that change what they show. */
export class ContentRuntime implements SourceControl {
  private readonly options: ContentRuntimeOptions;
  private manager: SourceManager | null = null;
  private switcher: RunningRotation | null = null;
  private colorCycle: RunningColorCycle | null = null;
  private readonly websiteRetry: WebsiteRetry;
  /** Set while the webpage is set up: the rotation must not take it off the display. */
  private readonly rotationHolders = new Set<string>();
  /** Set for good by {@link stop}: nothing is started any more. */
  private stopped = false;

  /** @param options the settings, the display, the clock and the log */
  constructor(options: ContentRuntimeOptions) {
    this.options = options;
    const { settings, wallClock, log } = options;
    this.websiteRetry = new WebsiteRetry({
      load: async () => this.manager?.show("website"),
      wanted: () => settings().screenMode === "website" && this.current !== "website",
      onLoaded: () => {
        this.restartSwitcher();
        options.onSwitched();
      },
      describe: errorMessage,
      wallClock,
      log,
    });
  }

  /** @returns whether the sources exist (they do not when the browser could not start) */
  get running(): boolean {
    return this.manager !== null;
  }

  /** @returns the mode on the display, null while none is */
  get current(): ServerScreenMode | null {
    return this.manager?.current ?? null;
  }

  /** @returns whether the webpage of the settings could not be loaded and is tried again */
  get websiteRetrying(): boolean {
    return this.websiteRetry.active;
  }

  /** @returns what the setup of the webpage finds on the display */
  get websiteRemote(): RemoteState {
    if (this.manager === null) return null;
    return this.current === null ? "loading" : this.manager.remote;
  }

  /**
   * Keep the rotation from starting, or start it again.
   * @param held whether it waits
   * @param holder who asks: it waits as long as one of them wants it to
   */
  holdRotation(held: boolean, holder: "website" | "editor" = "website"): void {
    if (held) this.rotationHolders.add(holder);
    else this.rotationHolders.delete(holder);
    this.restartSwitcher();
  }

  /**
   * Which sources are set up.
   * @returns the modes; none while the sources do not run
   */
  async usableModes(): Promise<ServerScreenMode[]> {
    return this.manager ? this.manager.usableModes() : [];
  }

  /**
   * Put a source on the display. A webpage that cannot be loaded is tried again later.
   * @param mode the source
   * @throws Error when the sources do not run or this one cannot start
   */
  async show(mode: ServerScreenMode): Promise<void> {
    if (!this.manager) throw new Error(t("web.error.sourcesNotRunning"));
    // The clock that stands in for the webpage may start again (another orientation) without ending the retry.
    if (mode === "website" || this.options.settings().screenMode !== "website") this.websiteRetry.forget();
    try {
      await this.manager.show(mode);
    } catch (error) {
      if (mode === "website") await this.retryWebsite(error);
      throw error;
    }
  }

  /**
   * Take over the sources, show the one of the settings and start the switcher and the colour cycle.
   * @param sources the sources in menu order
   * @throws Error when not even the clock can be shown
   */
  async start(sources: ReadonlyMap<ServerSource, ManagedSource>): Promise<void> {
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
      // Loading it at the new size failed (logged by the manager), and nothing is on the display now.
      if (this.current === null && this.options.settings().screenMode === "website") {
        await this.retryWebsite(new Error("not loaded again"));
      }
    } catch (error) {
      this.options.log.warn(`The content could not be drawn again (${errorMessage(error)}).`);
    }
  }

  /** Stop the rotation until {@link restartSwitcher}. */
  stopSwitcher(): void {
    this.switcher?.stop();
  }

  /** Start the rotation again with the settings now (the old one stops); without sources, or while it is held, there is none. */
  restartSwitcher(): void {
    const { settings, display, log, onSwitched } = this.options;
    const { manager } = this;
    this.stopSwitcher();
    this.switcher = null;
    if (!manager || this.stopped) return;
    this.switcher = startRotation({
      settings,
      conditions: () => ({
        suspended: this.rotationHolders.size > 0,
        connected: display.state === "connected",
        // Nobody sets something up in front of the display: who does it on the page holds the rotation.
        dialogOpen: false,
        transferBusy: display.busy,
      }),
      usable: () => manager.usableModes(),
      current: () => manager.current,
      show: async (source) => {
        await manager.show(source);
        return true;
      },
      onSwitched: () => {
        // The rotation comes back to the webpage by itself.
        this.websiteRetry.forget();
        onSwitched();
      },
      log,
    });
  }

  /** Start the colour cycle again with the settings now (the old one stops). */
  restartColorCycle(): void {
    const { settings, wallClock } = this.options;
    this.colorCycle?.stop();
    if (this.stopped) return;
    this.colorCycle = startColorCycle({
      settings,
      restyle: () => {
        this.manager?.restyle();
        void this.options.display.applyLeds();
      },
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
    this.websiteRetry.forget();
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
    if (!availableSources().includes(sourceOf(mode))) {
      log.info(`"${mode}" is not offered; the clock is shown instead.`);
    } else {
      try {
        await this.show(mode);
        return;
      } catch (error) {
        log.error(
          `The ${mode} source could not be started (${errorMessage(error)}); the clock is shown instead.`,
        );
      }
    }
    if (!this.stopped) await manager.show("clock");
  }

  /**
   * Try the webpage again later, unless its address is the problem: that does not get better by itself.
   * @param error why it could not be shown
   */
  private async retryWebsite(error: unknown): Promise<void> {
    if (!(await this.usableModes()).includes("website") || this.stopped) return;
    this.websiteRetry.forget();
    this.websiteRetry.begin(this.options.settings().websiteUrl, error);
  }
}
