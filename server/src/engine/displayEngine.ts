/**
 * The display engine: the connection lifecycle and, for every connection,
 * a frame pipeline. Sources hand their pictures to `submit`; the newest one is kept, sent while connected and sent
 * again in full after every reconnect, and is the preview of the status page.
 *
 * The dark mode (`shared/display/darkMode.ts`, D74) is applied here, once, to every picture on its way to the panel and to the
 * preview: the sources never know about it. The engine keeps the picture as the source drew it, so that the mode
 * starting or ending (a check once a second, like the loop of the exe) sends the same picture again, darkened or not.
 *
 * Brightness and orientation come from the settings (read anew for every connection, and applied at once when the
 * settings change); the brightness is clamped to `BRIGHTNESS_MAX` once more right before it reaches the panel.
 */

import { orientationFromString } from "../../../src/shared/display/connectionLogic";
import { darkenedCopy, isDarkModeActive } from "../../../src/shared/display/darkMode";
import { Orientation } from "../../../src/shared/display/lcdRevA";
import type { DisplaySize } from "../../../src/shared/display/lcdRevA";
import type { RgbaImage } from "../../../src/shared/display/rgb565";
import { FatalSerialError } from "../../../src/shared/display/serialErrors";
import type { AppSettings } from "../../../src/shared/settings";
import { BRIGHTNESS_MAX } from "../../../src/shared/settings";
import type { TransferHistory } from "../../../src/shared/display/transferHistory";
import { ConnectionLifecycle } from "./connectionLifecycle";
import type { DisplayState, LifecycleDeps } from "./connectionLifecycle";
import { FramePipeline } from "./framePipeline";
import { errorMessage } from "../../../src/shared/diagnostics/errorMessage";

/** What the engine needs. */
export interface DisplayEngineOptions {
  readonly openLink: LifecycleDeps["openLink"];
  /** The panel in portrait. */
  readonly size: DisplaySize;
  /** The current settings. */
  readonly settings: () => AppSettings;
  readonly resetOnStartup: boolean;
  readonly watchReset?: () => Promise<boolean>;
  /** The transfers so far, for the status page. */
  readonly history: TransferHistory;
  readonly log: { info(message: string): void; warn(message: string): void; debug(message: string): void };
  readonly onState?: (state: DisplayState) => void;
  /** A new picture arrived (the preview changed). */
  readonly onFrame?: () => void;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly random?: () => number;
  /** The send loop's first retry delay (tests make it short). */
  readonly retryBaseDelayMs?: number;
  /** The wall clock in milliseconds since 1970 (`Date.now`): the time of day the dark mode is checked against. */
  readonly wallClock?: () => number;
}

/** How often the engine checks whether the dark mode started or ended, in milliseconds. */
export const DARK_MODE_CHECK_MS = 1000;

/**
 * The frame size of a panel in an orientation.
 * @param size the panel in portrait
 * @param orientation the orientation setting
 * @returns the size of a frame
 */
export function frameSizeOf(size: DisplaySize, orientation: string): DisplaySize {
  const turned = orientationFromString(orientation);
  return turned === Orientation.LANDSCAPE || turned === Orientation.REVERSE_LANDSCAPE
    ? { width: size.height, height: size.width }
    : { width: size.width, height: size.height };
}

/** The display: connection, frames and preview. */
export class DisplayEngine {
  private readonly options: DisplayEngineOptions;
  private readonly lifecycle: ConnectionLifecycle;
  private pipeline: FramePipeline | null = null;
  private latest: RgbaImage | null = null;
  /** The newest picture as it goes to the panel: darkened, or the picture itself while the dark mode is off. */
  private shown: { readonly source: RgbaImage; readonly dark: boolean; readonly image: RgbaImage } | null =
    null;
  /** The picture last handed to the pipeline: the preview may look at `shown` in between, so it cannot tell what was sent. */
  private sent: RgbaImage | null = null;
  private darkTimer: ReturnType<typeof setInterval> | null = null;
  private wrongSizeLogged = false;

  /** @param options the transport, panel, settings and logger */
  constructor(options: DisplayEngineOptions) {
    this.options = options;
    this.lifecycle = new ConnectionLifecycle({
      openLink: options.openLink,
      size: options.size,
      settings: () => {
        const settings = options.settings();
        return {
          brightness: Math.min(settings.brightness, BRIGHTNESS_MAX),
          orientation: orientationFromString(settings.orientation),
        };
      },
      resetOnStartup: options.resetOnStartup,
      ...(options.watchReset ? { watchReset: options.watchReset } : {}),
      onConnected: (lcd, frame) => this.connected(lcd, frame),
      onDisconnected: () => this.disconnected(),
      ...(options.onState ? { onState: options.onState } : {}),
      log: options.log,
      ...(options.sleep ? { sleep: options.sleep } : {}),
      ...(options.random ? { random: options.random } : {}),
    });
  }

  /** @returns where the connection stands */
  get state(): DisplayState {
    return this.lifecycle.current;
  }

  /** @returns the size frames must have (the orientation of the settings) */
  frameSize(): DisplaySize {
    return frameSizeOf(this.options.size, this.options.settings().orientation);
  }

  /** @returns whether a transfer to the panel is running */
  get busy(): boolean {
    return this.pipeline?.busy ?? false;
  }

  /** @returns the newest picture as it goes to the panel (the preview), null before the first */
  latestFrame(): RgbaImage | null {
    return this.shownFrame();
  }

  /**
   * Apply a changed brightness to the panel at once (capped once more, like at every connection).
   * @returns resolves once the command is queued; a failure is logged (the connection reports its own loss)
   */
  async applyBrightness(): Promise<void> {
    try {
      await this.lifecycle.setBrightness(Math.min(this.options.settings().brightness, BRIGHTNESS_MAX));
    } catch (error) {
      this.options.log.warn(`Display: the brightness could not be sent (${errorMessage(error)}).`);
    }
  }

  /**
   * Apply a changed orientation: the connection is opened again (no panel reset) and the old picture, which has the
   * wrong size now, is dropped. The sources are restarted by the caller so they draw at the new size.
   */
  applyOrientation(): void {
    this.latest = null;
    this.shown = null;
    this.sent = null;
    this.wrongSizeLogged = false;
    this.lifecycle.reconfigure();
  }

  /** Start connecting. */
  start(): void {
    this.lifecycle.start();
    this.darkTimer ??= setInterval(() => this.checkDarkMode(), DARK_MODE_CHECK_MS);
  }

  /**
   * A new picture of a source: sent while connected, kept for the next connection and the preview.
   * @param image the picture, in the frame size of the current orientation
   */
  submit(image: RgbaImage): void {
    this.latest = image;
    this.sent = this.presented(image);
    this.pipeline?.submit(this.sent);
    this.options.onFrame?.();
  }

  /**
   * The newest picture as it goes to the panel now: darkened while the dark mode is on. The darkened copy is made once
   * per picture and mode, so the preview and the connections that follow get the same one.
   * @returns the picture, null before the first
   */
  private shownFrame(): RgbaImage | null {
    return this.latest ? this.presented(this.latest) : null;
  }

  /**
   * A picture as it goes to the panel now.
   * @param source the picture as the source drew it
   * @returns the darkened copy while the dark mode is on, else the picture itself
   */
  private presented(source: RgbaImage): RgbaImage {
    const clock = this.options.wallClock ?? Date.now;
    const settings = this.options.settings();
    const dark = isDarkModeActive(
      { enabled: settings.darkModeEnabled, from: settings.darkModeFrom, to: settings.darkModeTo },
      new Date(clock()),
    );
    if (this.shown?.source !== source || this.shown.dark !== dark) {
      this.shown = { source, dark, image: dark ? darkenedCopy(source) : source };
    }
    return this.shown.image;
  }

  /** The dark mode may have started or ended (or been changed in the settings): send the picture again if it differs. */
  private checkDarkMode(): void {
    const now = this.shownFrame();
    if (!now || now === this.sent) return;
    this.sent = now;
    this.pipeline?.submit(now);
    this.options.onFrame?.();
  }

  /** Stop: let the running transfer finish, turn the screen off, close the port. */
  async stop(): Promise<void> {
    if (this.darkTimer !== null) clearInterval(this.darkTimer);
    this.darkTimer = null;
    await this.lifecycle.stop(async () => {
      await this.pipeline?.flush();
    });
  }

  /**
   * A connection is ready: a new pipeline, and the newest picture in full.
   * @param lcd the driver
   * @param frame the frame size in the panel's orientation
   */
  private connected(lcd: ConstructorParameters<typeof FramePipeline>[0]["lcd"], frame: DisplaySize): void {
    this.pipeline = new FramePipeline({
      lcd,
      width: frame.width,
      height: frame.height,
      history: this.options.history,
      onFatalError: (error) => {
        this.lifecycle.lost(error instanceof FatalSerialError ? error : new FatalSerialError(error));
      },
      onWrongSize: (width, height) => {
        if (this.wrongSizeLogged) return;
        this.wrongSizeLogged = true;
        this.options.log.warn(
          `Display: a picture of ${width}×${height} was dropped; the display takes ${frame.width}×${frame.height}.`,
        );
      },
      log: (message) => this.options.log.debug(message),
      ...(this.options.retryBaseDelayMs === undefined
        ? {}
        : { retryBaseDelayMs: this.options.retryBaseDelayMs }),
    });
    if (this.latest) {
      this.sent = this.presented(this.latest);
      this.pipeline.submit(this.sent);
    }
  }

  /** The connection ended: stop sending. */
  private disconnected(): void {
    this.pipeline?.stop();
    this.pipeline = null;
  }
}
