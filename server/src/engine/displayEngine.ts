/**
 * The display engine: the connection lifecycle and, for every connection,
 * a frame pipeline. Sources hand their pictures to `submit`; the newest one is kept, sent while connected and sent
 * again in full after every reconnect, and is the preview of the status page.
 *
 * The dark mode (`shared/display/darkMode.ts`, D74) is applied here, once, to every picture on its way to the panel and to the
 * preview: the sources never know about it. The engine keeps the picture as the source drew it, so that the mode
 * starting or ending (a check once a second, like the loop of the exe) sends the same picture again, darkened or not.
 *
 * While a run against image retention is on (D97), the pictures of the sources are kept but not sent. The same holds while
 * a picture lies over the content (the code for setting up the PIN, D107).
 *
 * Brightness and orientation come from the settings (read anew for every connection, and applied at once when the
 * settings change); the brightness is clamped to `BRIGHTNESS_MAX` once more right before it reaches the panel.
 */

import { shownAppStyle } from "../../../src/shared/appearance/colorCycle";
import { ledColor, type Rgb } from "../../../src/shared/appearance/ledColor";
import type { HandshakeGate } from "../../../src/shared/display/handshakeGate";
import { orientationFromString } from "../../../src/shared/display/connectionLogic";
import { darkenedCopy, isDarkModeActive } from "../../../src/shared/display/darkMode";
import { RetentionRun } from "../../../src/shared/display/imageRetention";
import { DEFAULT_CAPABILITIES, Orientation } from "../../../src/shared/display/panelDriver";
import type { DisplaySize, PanelCapabilities } from "../../../src/shared/display/panelDriver";
import type { RgbaImage } from "../../../src/shared/display/rgb565";
import { FatalSerialError } from "../../../src/shared/display/serialErrors";
import type { AppSettings } from "../../../src/shared/settings";
import { BRIGHTNESS_MAX } from "../../../src/shared/settings";
import type { ConnectionFacts } from "../../../src/shared/diagnostics/connectionFacts";
import type { TransferHistory } from "../../../src/shared/display/transferHistory";
import { ConnectionLifecycle } from "./connectionLifecycle";
import type { DisplayState, LifecycleDeps } from "./connectionLifecycle";
import { FramePipeline } from "./framePipeline";
import { errorMessage } from "../../../src/shared/diagnostics/errorMessage";

/** What the engine needs. */
export interface DisplayEngineOptions {
  readonly openLink: LifecycleDeps["openLink"];
  /** The panel in portrait, until a connected one names another size. */
  readonly size: DisplaySize;
  /** The current settings. */
  readonly settings: () => AppSettings;
  readonly resetOnStartup: boolean;
  readonly watchReset?: () => Promise<boolean>;
  /** The transfers so far, for the status page. */
  readonly history: TransferHistory;
  readonly log: LifecycleDeps["log"];
  /** Records the connection for the problem report. */
  readonly facts?: ConnectionFacts;
  /** The memory of failed handshakes; a picked model clears it. */
  readonly gate?: HandshakeGate;
  readonly onState?: (state: DisplayState) => void;
  /** A new picture arrived (the preview changed). */
  readonly onFrame?: () => void;
  /** The connected panel has another size than the one before: the content has to be drawn again. */
  readonly onSize?: () => void;
  /** A run against image retention started or ended. */
  readonly onRetention?: () => void;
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
  /** The panel in portrait. */
  private size: DisplaySize;
  private pipeline: FramePipeline | null = null;
  private retention: RetentionRun | null = null;
  private latest: RgbaImage | null = null;
  /** The picture that lies over the content, null while there is none. */
  private overlay: RgbaImage | null = null;
  /** The newest picture as it goes to the panel: darkened, or the picture itself while the dark mode is off. */
  private shown: { readonly source: RgbaImage; readonly dark: boolean; readonly image: RgbaImage } | null =
    null;
  /**
   * The picture last handed to `present`: the preview may look at `shown` in between, so it cannot tell what was sent.
   * During a run against image retention it waits here for the end.
   */
  private sent: RgbaImage | null = null;
  private darkTimer: ReturnType<typeof setInterval> | null = null;
  private wrongSizeLogged = false;
  private panel: PanelCapabilities = DEFAULT_CAPABILITIES;
  private overUsb = false;

  /** @param options the transport, panel, settings and logger */
  constructor(options: DisplayEngineOptions) {
    this.options = options;
    this.size = options.size;
    this.lifecycle = new ConnectionLifecycle({
      openLink: async (onLost, wait) => {
        const link = await options.openLink(onLost, wait);
        this.overUsb = link.usb === true;
        return link;
      },
      settings: () => {
        const settings = options.settings();
        return {
          brightness: Math.min(settings.brightness, BRIGHTNESS_MAX),
          orientation: orientationFromString(settings.orientation),
          ledColor: this.ledColorNow(),
        };
      },
      resetOnStartup: options.resetOnStartup,
      ...(options.watchReset ? { watchReset: options.watchReset } : {}),
      onConnected: (lcd, frame) => {
        const wasRound = this.panel.round === true;
        this.panel = lcd.capabilities;
        // A display of the same size but the other shape needs its cards drawn again, too.
        const reshaped = wasRound !== (this.panel.round === true);
        if (!this.takeSize(lcd.getPortraitSize()) && reshaped) this.options.onSize?.();
        this.connected(lcd, frame);
      },
      onDisconnected: () => this.disconnected(),
      ...(options.onState ? { onState: options.onState } : {}),
      log: options.log,
      ...(options.facts ? { facts: options.facts } : {}),
      // A model picked while the greeting ran counts over the block that greeting set.
      allowAgain: () => options.gate?.allowAgain(),
      ...(options.sleep ? { sleep: options.sleep } : {}),
      ...(options.random ? { random: options.random } : {}),
    });
  }

  /** @returns where the connection stands */
  get state(): DisplayState {
    return this.lifecycle.current;
  }

  /** @returns what the panel can do (the 3.5" panel until a connected one says otherwise) */
  get capabilities(): PanelCapabilities {
    return this.panel;
  }

  /** @returns whether the display is a USB device without a serial port */
  get usb(): boolean {
    return this.overUsb;
  }

  /** @returns the size frames must have (the orientation of the settings) */
  frameSize(): DisplaySize {
    return frameSizeOf(this.size, this.options.settings().orientation);
  }

  /** @returns whether a transfer to the panel is running */
  get busy(): boolean {
    return this.pipeline?.busy ?? false;
  }

  /** @returns the time a run against image retention still takes in milliseconds, null while there is none */
  get retentionRemainingMs(): number | null {
    return this.retention?.remainingMs ?? null;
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
   * Give the LEDs on the back the colour of the moment: after a change of their brightness or of the colours of the app,
   * and with every step of the colour cycle.
   * @returns resolves once the command is queued; a failure is logged (the connection reports its own loss)
   */
  async applyLeds(): Promise<void> {
    try {
      await this.lifecycle.setLedColor(this.ledColorNow());
    } catch (error) {
      this.options.log.warn(`Display: the color of the LEDs could not be sent (${errorMessage(error)}).`);
    }
  }

  /** @returns the colour of the LEDs: the primary colour the app shows now, at their brightness */
  private ledColorNow(): Rgb {
    const settings = this.options.settings();
    const now = (this.options.wallClock ?? Date.now)();
    const own = { primary: settings.appHuePrimary, secondary: settings.appHueSecondary };
    const { primary } = shownAppStyle(own, settings.appColorCycleSince, now);
    return ledColor(primary, settings.ledBrightness);
  }

  /**
   * Apply a changed orientation: the connection is opened again (no panel reset) and the old picture, which has the
   * wrong size now, is dropped. The sources are restarted by the caller so they draw at the new size.
   */
  applyOrientation(): void {
    this.dropPictures();
    this.lifecycle.reconfigure();
  }

  /** Apply a changed display model: the connection is opened again, and the panel may turn out to have another size. */
  applyModel(): void {
    // Picking a model lets a display be asked again that did not identify itself.
    this.options.gate?.allowAgain();
    this.lifecycle.changeModel();
  }

  /** Forget the pictures: they have the wrong size now. */
  private dropPictures(): void {
    this.latest = null;
    this.overlay = null;
    this.shown = null;
    this.sent = null;
    this.wrongSizeLogged = false;
  }

  /**
   * Take over the size of the connected panel. A new one drops the old picture and has the content drawn again.
   * @param size the panel in portrait
   * @returns whether the size was another one (onSize is told then)
   */
  private takeSize(size: DisplaySize): boolean {
    if (size.width === this.size.width && size.height === this.size.height) return false;
    this.size = size;
    this.options.log.info(`Display: the panel has ${size.width}×${size.height} pixels.`);
    this.dropPictures();
    this.options.onSize?.();
    return true;
  }

  /**
   * Start a run against image retention (D97): white and black in turn for one minute, then the content again. A run
   * that is already on goes on.
   * @returns whether a run is on; false without a connection
   */
  startRetention(): boolean {
    if (this.retention) return true;
    const pipeline = this.pipeline;
    if (!pipeline) return false;
    this.options.log.info("Image retention: started.");
    const { width, height } = this.frameSize();
    this.retention = new RetentionRun({
      busy: () => pipeline.busy,
      fill: (white) =>
        pipeline.submit({
          data: new Uint8Array(width * height * 4).fill(white ? 0xff : 0x00),
          width,
          height,
        }),
      onFinished: () => this.endRetention("finished"),
    });
    this.retention.start();
    this.options.onRetention?.();
    return true;
  }

  /** End a run against image retention early; the content comes back. */
  stopRetention(): void {
    this.endRetention("stopped");
  }

  /**
   * End the run, if one is on, and send the content again (without a connection the next one does).
   * @param reason why, for the log
   */
  private endRetention(reason: string): void {
    if (!this.retention) return;
    this.retention.stop();
    this.retention = null;
    this.options.log.info(`Image retention: ${reason}.`);
    if (this.sent) this.pipeline?.submit(this.sent);
    this.options.onRetention?.();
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
    if (!this.overlay) this.present(this.presented(image));
  }

  /**
   * Lay a picture over the content until it is taken away; the pictures of the sources are kept meanwhile.
   * @param image the picture, in the frame size of the current orientation; null for the content again
   */
  showOverlay(image: RgbaImage | null): void {
    if (image === this.overlay) return;
    this.overlay = image;
    const { width, height } = this.frameSize();
    // Without a picture of a source yet, a black one: what lay over the content must not stay.
    this.present(this.shownFrame() ?? { data: new Uint8Array(width * height * 4), width, height });
  }

  /**
   * Send a picture, or keep it for the end of a run against image retention.
   * @param image the picture as it goes to the panel
   */
  private present(image: RgbaImage): void {
    this.sent = image;
    if (!this.retention) this.pipeline?.submit(image);
    this.options.onFrame?.();
  }

  /**
   * The newest picture as it goes to the panel now: darkened while the dark mode is on. The darkened copy is made once
   * per picture and mode, so the preview and the connections that follow get the same one.
   * @returns the picture, null before the first
   */
  private shownFrame(): RgbaImage | null {
    const source = this.overlay ?? this.latest;
    return source ? this.presented(source) : null;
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
    this.present(now);
  }

  /** Stop: let the running transfer finish, turn the screen off, close the port. */
  async stop(): Promise<void> {
    if (this.darkTimer !== null) clearInterval(this.darkTimer);
    this.darkTimer = null;
    // Else the run would keep the pipeline busy, and the flush would wait for its end.
    this.endRetention("ended with the server");
    await this.lifecycle.stop(async () => {
      await this.pipeline?.flush();
      // Nothing may follow the command that turns the screen off.
      this.pipeline?.stop();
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
      onRetry: (error, retry) => {
        this.options.facts?.retried();
        if (retry === 1) {
          this.options.log.warn(`Display: sending failed, trying again (${errorMessage(error)}).`);
        }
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
    const newest = this.shownFrame();
    if (newest) {
      this.sent = newest;
      this.pipeline.submit(newest);
    }
  }

  /**
   * The connection ended: stop sending.
   * @returns resolves once the running transfer has ended
   */
  private async disconnected(): Promise<void> {
    const { pipeline } = this;
    pipeline?.stop();
    this.pipeline = null;
    this.endRetention("ended with the connection");
    await pipeline?.flush();
  }
}
