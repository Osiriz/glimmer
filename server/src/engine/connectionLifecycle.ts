/**
 * The connection to the panel over its whole life: open, reset, init,
 * run until the link is lost, wait and come back, and on stop let the running transfer finish, turn the screen off
 * and close the port.
 *
 * It is built from the same shared rules as the exe's renderer: `runInitSequence` (reset, close, wait 5 s,
 * reopen, then screen on, brightness, orientation twice), `shouldResetOnConnect` (after a loss one reset per loss
 * episode, never a reset loop) and `nextReconnectDelayMs` (1 s to 15 s with jitter). The server adds the reset at
 * start (`RESET_ON_STARTUP`, like the Python original) and the check whether the panel obeyed the reset: a
 * working panel leaves the bus for about 2 s, a hung one stays. A hung panel is reported and the engine
 * runs on; the next loss (the user unplugs it) brings a new reset.
 */

import { runInitSequence } from "../../../src/shared/display/initSequence";
import type { Rgb } from "../../../src/shared/appearance/ledColor";
import { backlightLevel } from "../../../src/shared/display/panelDriver";
import type { DisplaySize, Orientation, PanelDriver } from "../../../src/shared/display/panelDriver";
import { nextReconnectDelayMs } from "../../../src/shared/display/reconnectPolicy";
import { shouldResetOnConnect } from "../../../src/shared/display/connectionLogic";
import {
  causeKey,
  FatalSerialError,
  NoAnswerError,
  UnrecognisedDisplayError,
  UnsupportedDisplayError,
} from "../../../src/shared/display/serialErrors";
import {
  DeviceMissingError,
  NoPermissionError,
  NotASerialPortError,
  PortLockedError,
} from "../display/serialErrorMap";
import { describeDuration } from "../../../src/shared/diagnostics/duration";
import type { ConnectionFacts } from "../../../src/shared/diagnostics/connectionFacts";
import type { FailureCode } from "../../../src/shared/diagnostics/displayFacts";

/** An open display (a serial port, a USB device or the simulated display). */
export interface DisplayLink {
  /** Whether it is a USB device without a serial port (the page says how the display is connected). */
  readonly usb?: true;
  /** Build the driver that speaks its protocol. */
  createDriver(): PanelDriver;
  close(): Promise<void>;
  /** The display answered: it is the one in use now. */
  identified?(): void;
  /** End a long greeting at once; nothing is sent afterwards. Only where the greeting waits for the panel. */
  cancel?(): Promise<void>;
}

/** Where the connection stands. */
export type DisplayState =
  /** Opening, resetting or initialising. */
  | "connecting"
  /** Frames go out. */
  | "connected"
  /** The panel ignored the reset (it shows nothing until it is unplugged briefly) or does not answer; then retrying. */
  | "notResponding"
  /** The display is a model that is known and too small for the content. */
  | "unsupported"
  /** The display did not identify itself as a supported one; nothing is sent to it until the model changes. */
  | "unrecognised"
  /** The device is not there (unplugged, not mapped, wrong path); retrying. */
  | "missing"
  /** Another process holds the port; retrying. */
  | "locked"
  /** The path is no serial device; retrying. */
  | "notASerialPort"
  /** The container may not open the device (`DEVICE_GID`); retrying. */
  | "noPermission"
  /** Any other failure; retrying. */
  | "error"
  /** Stopped for good (shutdown). */
  | "stopped";

/** The states of a failed connect; each is a failure code of the problem report. */
export type FailureState = Extract<DisplayState, FailureCode>;

/** What the panel gets during the init sequence. */
export interface DisplaySettings {
  /** Already clamped to `BRIGHTNESS_MAX`. */
  readonly brightness: number;
  /** The colour of the LEDs on the back, already dimmed; only a display that has them is told. */
  readonly ledColor: Rgb;
  readonly orientation: Orientation;
}

/** What the lifecycle needs from the server. */
export interface LifecycleDeps {
  /**
   * Open the display; `onLost` is called once when it fails on its own. Opening may take a while (a display that has to
   * wake up): `wait` is a wait that a stop interrupts.
   */
  readonly openLink: (
    onLost: (error: FatalSerialError) => void,
    wait: (ms: number) => Promise<void>,
  ) => Promise<DisplayLink>;
  /** The settings now (read for every init, and again after it to catch up with changes). */
  readonly settings: () => DisplaySettings;
  /** Reset the panel at the first connection (`RESET_ON_STARTUP`); a panel without that command never is. */
  readonly resetOnStartup: boolean;
  /**
   * Watch whether the panel leaves the bus after a reset: resolves true as soon as it is gone, false when it
   * stayed for the whole check. Absent where there is no bus to watch (the simulated display).
   */
  readonly watchReset?: () => Promise<boolean>;
  /** A connection is ready: frames may go out through `lcd`, `frame` is the size in its orientation. */
  readonly onConnected: (lcd: PanelDriver, frame: DisplaySize) => void;
  /** The connection ended (loss, stop or new settings): stop sending; resolves once the running transfer has ended. */
  readonly onDisconnected: () => Promise<void>;
  /** The state changed. */
  readonly onState?: (state: DisplayState) => void;
  readonly log: Record<"debug" | "info" | "notice" | "warn", (message: string) => void>;
  /** Records the connection for the problem report. */
  readonly facts?: ConnectionFacts;
  /** Lets a display be asked again that did not identify itself, after the user picked a model meanwhile. */
  readonly allowAgain?: () => void;
  /** The clock in milliseconds, for the length of an outage (default `Date.now`). */
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly random?: () => number;
}

/** How long a reopen after the reset keeps trying while the panel re-enumerates. */
const REOPEN_ATTEMPTS = 10;
const REOPEN_INTERVAL_MS = 500;
/** Pauses of the init sequence and of `screenOff` before the port closes. */
const SCREEN_OFF_WAIT_MS = 50;

/**
 * The state that belongs to a connection error.
 * @param error the error
 * @returns the state
 */
export function stateOfError(error: unknown): FailureState {
  if (error instanceof DeviceMissingError) return "missing";
  if (error instanceof PortLockedError) return "locked";
  if (error instanceof NotASerialPortError) return "notASerialPort";
  if (error instanceof NoPermissionError) return "noPermission";
  if (error instanceof UnsupportedDisplayError) return "unsupported";
  if (error instanceof UnrecognisedDisplayError) return "unrecognised";
  if (error instanceof NoAnswerError) return "notResponding";
  return "error";
}

/** Thrown inside the run loop when a stop interrupted it. */
class Stopped extends Error {}

/** The connection to one panel. */
export class ConnectionLifecycle {
  private readonly deps: LifecycleDeps;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private state: DisplayState = "connecting";
  private link: DisplayLink | null = null;
  private lcd: PanelDriver | null = null;
  private stopped = false;
  private running: Promise<void> | null = null;
  private wakeUp: (() => void) | null = null;
  private loss: ((error: FatalSerialError) => void) | null = null;
  /** A loss the link reported while nobody waited for one yet (during the init). */
  private pendingLoss: FatalSerialError | null = null;
  private reconnectAttempts = 0;
  private resetDoneThisEpisode = false;
  private firstEpisode = true;
  /** The outage the log told about: since when, and the causes it named. */
  private outage: { readonly since: number; readonly causes: Set<string> } | null = null;
  /** The notes of the driver the log has had since the display was last connected. */
  private readonly noted = new Set<string>();
  /** The connection is closed on purpose to apply new settings: no reset, no warning (see {@link reconfigure}). */
  private reconfiguring = false;
  /** Another model was picked since the display was opened (see {@link changeModel}). */
  private modelChanged = false;
  /** The run waits for its next try. */
  private waiting = false;

  /** @param deps the transport, panel, settings and callbacks */
  constructor(deps: LifecycleDeps) {
    this.deps = deps;
    this.sleepFn = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  /** @returns where the connection stands */
  get current(): DisplayState {
    return this.state;
  }

  /** Start connecting (and keep the connection up until `stop()`). */
  start(): void {
    this.running ??= this.run();
  }

  /**
   * Report that the connection broke (a fatal error of the send loop); the lifecycle closes it and comes back.
   * @param error what broke it
   */
  lost(error: FatalSerialError): void {
    this.loss?.(error);
  }

  /**
   * Send a new brightness through the connection that is up; nothing happens while there is none (the next
   * connection reads the settings anyway).
   * @param level the brightness in percent (the caller has capped it)
   * @returns resolves once the command is queued
   */
  async setBrightness(level: number): Promise<void> {
    const { lcd } = this;
    if (this.state === "connected" && lcd) await lcd.setBrightness(backlightLevel(lcd.capabilities, level));
  }

  /**
   * Colour the LEDs through the connection that is up; nothing happens while there is none or for a display without them.
   * @param color red, green and blue
   * @returns resolves once the command is queued
   */
  async setLedColor(color: Rgb): Promise<void> {
    const { lcd } = this;
    if (this.state === "connected" && lcd?.capabilities.leds) await lcd.setLedColor?.(color);
  }

  /**
   * Apply new settings that need a new connection (the orientation changes the size of every frame): the
   * connection that is up is closed and opened again at once, without the panel reset a real loss would get.
   * @returns false while no connection is up (the next connection reads the settings anyway)
   */
  reconfigure(): boolean {
    if (this.loss === null || this.stopped) return false;
    this.reconfiguring = true;
    this.loss(new FatalSerialError(new Error("The settings changed.")));
    return true;
  }

  /**
   * Connect again with another display model. Unlike the other settings it cannot be sent to an open display: a
   * connection that is just being made is made again, and a wait for the next try ends, because another model is picked
   * just when the connection fails.
   */
  changeModel(): void {
    if (this.reconfigure()) return;
    this.modelChanged = true;
    if (this.waiting) this.wakeUp?.();
  }

  /**
   * Stop for good: let the running transfer finish, turn the screen off, close the port.
   * @param finishTransfers resolves once the running transfer is done (the engine's pipeline)
   */
  async stop(finishTransfers: () => Promise<void> = async () => undefined): Promise<void> {
    if (this.stopped) {
      await this.running;
      return;
    }
    this.stopped = true;
    this.deps.facts?.closed();
    this.wakeUp?.();
    this.loss?.(new FatalSerialError(new Error("Stopping.")));
    if (!this.lcd) await this.link?.cancel?.().catch(() => undefined);
    await this.running;
    if (this.lcd && this.link) {
      try {
        await finishTransfers();
        await this.lcd.screenOff();
        await this.sleepFn(SCREEN_OFF_WAIT_MS);
        this.deps.log.info("Display: screen turned off.");
        await this.deps.onDisconnected();
      } catch (error) {
        this.deps.log.warn(`Display: could not turn the screen off (${describe(error)}).`);
      }
    }
    await this.closeLink();
    this.setState("stopped");
  }

  /** The loop: connect, run until the loss, wait, again. */
  private async run(): Promise<void> {
    while (!this.stopped) {
      try {
        await this.connect();
        this.reconnectAttempts = 0;
        this.resetDoneThisEpisode = false;
        this.firstEpisode = false;
        const error = await this.untilLost();
        if (this.stopped) return;
        const transferEnded = this.deps.onDisconnected();
        if (this.reconfiguring) {
          this.deps.log.info("Display: reconnecting to apply the settings.");
          // A picture that is cut off leaves the panel waiting for its pixels: it would take the next commands for them.
          await this.interruptible(transferEnded);
        } else {
          this.deps.facts?.lost();
          this.warnOutage(`Display: connection lost (${describe(error)}).${this.context()}`);
        }
        await this.closeLink();
        this.lcd = null;
        // An error state stays until the next success, so a retry in the same state is not logged again.
        this.setState("connecting");
      } catch (error) {
        if (this.stopped || error instanceof Stopped) return;
        await this.closeLink();
        this.lcd = null;
        const failure = stateOfError(error);
        this.deps.facts?.failed(failure);
        // A model picked while the greeting ran: that was the user trying again, at once and past the block.
        if (failure === "unrecognised" && this.modelChanged) {
          this.deps.allowAgain?.();
          continue;
        }
        this.setState(failure, error);
        // A stop during the wait ends it with `Stopped`; the loop condition then ends the run. Another model ends it, too.
        this.waiting = true;
        await this.interruptibleSleep(nextReconnectDelayMs(this.reconnectAttempts, this.deps.random)).catch(
          () => undefined,
        );
        this.waiting = false;
      }
      this.reconnectAttempts++;
    }
  }

  /** Open, reset when due, run the init sequence and hand the connection to the engine. */
  private async connect(): Promise<void> {
    const resetDue = this.firstEpisode
      ? this.deps.resetOnStartup && !this.resetDoneThisEpisode
      : !this.reconfiguring && shouldResetOnConnect(this.reconnectAttempts, this.resetDoneThisEpisode);
    this.reconfiguring = false;
    let lcd = await this.open();
    const reset = resetDue && lcd.capabilities.reset;
    const watch: { obeyed: Promise<boolean> | null } = { obeyed: null };
    if (reset) {
      this.resetDoneThisEpisode = true;
      this.deps.log.info("Display: resetting the panel.");
    }
    this.deps.facts?.step("init");
    const settings = this.deps.settings();
    lcd = await runInitSequence(
      lcd,
      { resetFirst: reset, brightness: () => settings.brightness },
      {
        closeSession: async () => {
          await this.closeLink();
          watch.obeyed = this.deps.watchReset?.() ?? null;
        },
        reopenSession: async () => {
          const reopened = await this.reopen();
          this.deps.facts?.step("init");
          return reopened;
        },
        applyOrientation: () => this.applyOrientation(settings.orientation),
        sleep: (ms) => this.interruptibleSleep(ms),
        log: (message) => this.deps.log.debug(message),
      },
    );
    this.lcd = lcd;
    // The check may take seconds; a stop must not wait for it.
    const responding = watch.obeyed === null ? true : await this.interruptible(watch.obeyed);
    if (lcd.capabilities.leds) await lcd.setLedColor?.(settings.ledColor);
    await this.catchUp(lcd, settings);
    // A stop during these writes had nothing to interrupt: untilLost() would wait forever.
    if (this.stopped) throw new Stopped();
    if (responding) this.deps.facts?.connected();
    else this.deps.facts?.failed("notResponding");
    this.setState(responding ? "connected" : "notResponding");
    this.deps.onConnected(lcd, { width: lcd.getWidth(), height: lcd.getHeight() });
  }

  /**
   * Send the settings that changed during the init sequence: {@link reconfigure} and {@link setBrightness} had no
   * connection to act on. Repeated until nothing changed while the commands went out.
   * @param lcd the driver
   * @param sent the settings the init sequence sent
   */
  private async catchUp(lcd: PanelDriver, sent: DisplaySettings): Promise<void> {
    for (
      let latest = this.deps.settings();
      latest.brightness !== sent.brightness ||
      latest.orientation !== sent.orientation ||
      String(latest.ledColor) !== String(sent.ledColor);
      latest = this.deps.settings()
    ) {
      if (latest.brightness !== sent.brightness) {
        await lcd.setBrightness(backlightLevel(lcd.capabilities, latest.brightness));
      }
      if (latest.orientation !== sent.orientation) await lcd.setOrientation(latest.orientation);
      if (String(latest.ledColor) !== String(sent.ledColor) && lcd.capabilities.leds) {
        await lcd.setLedColor?.(latest.ledColor);
      }
      sent = latest;
    }
  }

  /**
   * Open the display and ask it for its size.
   * @returns the driver
   */
  private async open(): Promise<PanelDriver> {
    this.modelChanged = false;
    this.deps.facts?.step("open");
    const link = await this.deps.openLink(
      (error) => {
        if (this.loss) this.loss(error);
        else this.pendingLoss ??= error;
      },
      (ms) => this.interruptibleSleep(ms),
    );
    this.link = link;
    // A stop that came while the display was opened: it gets nothing.
    if (this.stopped) throw new Stopped();
    const lcd = link.createDriver();
    this.deps.facts?.step("greeting");
    await lcd.initSize();
    link.identified?.();
    this.deps.facts?.sized(lcd.getPortraitSize(), lcd.capabilities);
    for (const note of lcd.notes) {
      if (this.noted.has(note)) continue;
      this.noted.add(note);
      this.deps.log.warn(`Display: ${note}.${this.context()}`);
    }
    this.lcd = lcd;
    return lcd;
  }

  /**
   * Open again after the reset; the panel may still be re-enumerating, so a missing device is retried briefly.
   * @returns the driver on the new link
   */
  private async reopen(): Promise<PanelDriver> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.open();
      } catch (error) {
        if (!(error instanceof DeviceMissingError) || attempt >= REOPEN_ATTEMPTS) throw error;
        await this.interruptibleSleep(REOPEN_INTERVAL_MS);
      }
    }
  }

  /**
   * Send the orientation through the current driver.
   * @param orientation the orientation of the settings
   */
  private async applyOrientation(orientation: Orientation): Promise<void> {
    await this.lcd?.setOrientation(orientation);
  }

  /** @returns the error of the loss, once `lost()` or the link reported it */
  private untilLost(): Promise<FatalSerialError> {
    const pending = this.pendingLoss;
    this.pendingLoss = null;
    if (pending) return Promise.resolve(pending);
    if (this.modelChanged) {
      this.reconfiguring = true;
      return Promise.resolve(new FatalSerialError(new Error("The settings changed.")));
    }
    return new Promise((resolve) => {
      this.loss = (error) => {
        this.loss = null;
        resolve(error);
      };
    });
  }

  /** Close the transport, if one is open. */
  private async closeLink(): Promise<void> {
    const link = this.link;
    this.link = null;
    this.loss = null;
    this.pendingLoss = null;
    await link?.close();
  }

  /**
   * Wait, unless a stop comes first.
   * @param ms how long
   * @returns resolves after the wait
   */
  private interruptibleSleep(ms: number): Promise<void> {
    return this.interruptible(this.sleepFn(ms));
  }

  /**
   * Wait for a promise, unless a stop comes first (then it throws `Stopped`).
   * @param promise what to wait for
   * @returns its value
   */
  private async interruptible<T>(promise: Promise<T>): Promise<T> {
    if (this.stopped) throw new Stopped();
    const woken = new Promise<null>((resolve) => (this.wakeUp = () => resolve(null)));
    const result = await Promise.race([promise.then((value) => ({ value })), woken]);
    this.wakeUp = null;
    if (result === null || this.stopped) throw new Stopped();
    return result.value;
  }

  /** @returns protocol, USB IDs and step for the end of a log line, empty without a record */
  private context(): string {
    const label = this.deps.facts?.label();
    return label === undefined ? "" : ` [${label}]`;
  }

  /**
   * Log a problem of the connection; the end of the outage is logged when the display is connected again.
   * @param message the message
   * @param cause what the retries may run into again: it is logged once per outage
   */
  private warnOutage(message: string, cause?: string): void {
    this.outage ??= { since: (this.deps.now ?? Date.now)(), causes: new Set() };
    if (cause !== undefined) this.outage.causes.add(cause);
    this.deps.log.warn(message);
  }

  /** The display is connected: say so, and how long it was gone when the log told about it. */
  private logConnected(): void {
    this.noted.clear();
    if (this.outage === null) {
      this.deps.log.info("Display: connected.");
      return;
    }
    const duration = describeDuration((this.deps.now ?? Date.now)() - this.outage.since);
    this.outage = null;
    this.deps.log.notice(`Display: connected again after ${duration}.`);
  }

  /**
   * Change the state; a change is logged once (a retry in the same state is not, unless it fails for another reason).
   * @param state the new state
   * @param error what caused it
   */
  private setState(state: DisplayState, error?: unknown): void {
    const cause = error === undefined ? undefined : describe(error);
    const key = error === undefined ? undefined : causeKey(error);
    if (state === this.state && (key === undefined || this.outage?.causes.has(key))) return;
    let hint = "";
    if (state === "noPermission") {
      hint = " DEVICE_GID must be the group of the device on the host (docs/docker.md).";
    } else if (state === "unrecognised") {
      hint =
        " Nothing is sent to it until the display model is changed or Glimmer restarts; other displays are still looked for.";
    }
    this.state = state;
    if (state === "notResponding" && cause === undefined) {
      this.warnOutage(
        `Display: the panel ignored the reset. Unplug it briefly; it comes back on its own.${this.context()}`,
      );
    } else if (cause !== undefined) {
      const retrying = state === "unrecognised" ? "" : "; retrying";
      this.warnOutage(`Display: ${state} (${cause})${retrying}.${hint}${this.context()}`, key);
    } else if (state === "connected") {
      this.logConnected();
    }
    this.deps.onState?.(state);
  }
}

/**
 * A short description of an error for the log: its kind and message.
 * @param error the error
 * @returns the text
 */
function describe(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}
