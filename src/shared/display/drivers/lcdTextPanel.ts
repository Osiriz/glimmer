/**
 * The driver of the three HID displays that share one text protocol (Thermaltake 6" `264a:2347`, Cooler Master Core LCD 6"
 * `2516:023a`, AIGO Xingcanchen `1d6b:0103`); what differs stands in `usb/textPanels.ts`. Not tried on the real panels.
 *
 * The pictures are a baseline JPEG in slices of 1000 bytes, one report each. A card that does not change is covered by
 * `resendMs`: Thermaltake and the Cooler Master get their last picture again (with a fresh counter), AIGO gets its
 * heartbeat — and a heartbeat also goes out before a picture when enough time has passed, pictures or not. The heartbeat
 * distance is measured with a monotonic clock. Only the Thermaltake takes a brightness command; the pixels are darkened
 * where the backlight cannot be set (like `lcdTrofeo.ts`).
 *
 * A failed start is a normal connection error with the usual retries: unlike the Trofeo, these displays share their IDs
 * with no device that a greeting could restart, and the Cooler Master reboots at its own pace when it starts.
 */

import { replyExcerpt } from "../../diagnostics/replyExcerpt";
import type { DisplaySize, Orientation, PanelCapabilities } from "../panelDriver";
import { NoAnswerError, RefusedError } from "../serialErrors";
import { jpegWithinLimit } from "../usb/jpeg";
import {
  commandReport,
  commandText,
  parseReply,
  pictureReports,
  REPLY_TEXT_MAX,
  showsRealtimeDisplay,
  unframeReport,
  type TextPanelConfig,
} from "../usb/textPanels";
import type { HidLink } from "./lcdTrofeo";
import { checkBrightness, PanelBase, type PictureRect } from "./panelBase";
import { pause } from "./panelTransactions";
import { dimPixels, TURNS_LANDSCAPE_PANEL, turnPixels, type QuarterTurns } from "./pixels";

/** How long a command waits for its answer, and how many reports are read in that time. */
export const REPLY_WAIT_MS = 3000;
export const REPLIES_PER_COMMAND = 8;
/** How long old answers are thrown away, one report at a time (AIGO, after waking it up). */
export const DISCARD_PAUSE_MS = 10;
export const DISCARD_REPORTS = 16;
/** The pause after a picture. */
const FRAME_PAUSE_MS = 1;
/** The parts of a picture report that are not pixels, for the cost of the diff. */
const REPORT_OVERHEAD_BYTES = 24;

/** The last picture in the orientation it was drawn in. */
interface Picture {
  readonly pixels: Uint8Array;
  readonly size: DisplaySize;
  readonly turns: QuarterTurns;
}

/** How a command may be answered. */
interface CommandOptions {
  /** An answer is required: silence fails the connection (Thermaltake). */
  readonly requireAnswer?: true;
  /** Whatever comes or nothing at all is fine (`power`, the heartbeat of AIGO). */
  readonly ignoreAnswer?: true;
  /** Silence or a refusal counts as success when the display already showed the pictures (AIGO, `realtimeDisplay`). */
  readonly tolerateAlreadyShowing?: true;
}

/** The driver of the three text panels. */
export class LcdTextPanel extends PanelBase {
  readonly capabilities: PanelCapabilities;
  private readonly link: HidLink;
  private readonly config: TextPanelConfig;
  private readonly wallClock: () => number;
  /** The monotonic clock, for the distance between two heartbeats. */
  private readonly now: () => number;
  private seq: number;
  private counter = 0;
  private brightness = 100;
  private off = false;
  private picture: Picture | null = null;
  /** The JPEG that is on the panel; the repeat sends it again with a fresh counter. */
  private jpeg: Uint8Array | null = null;
  /** The reports of the picture that is on the panel. */
  private slices: Uint8Array[] | null = null;
  private lastHeartbeat = 0;
  /** Whether the display already showed the pictures when it was met (AIGO, from the answer to `conn`). */
  private showing = false;
  /** What was accepted although it was not expected, once per kind. */
  private readonly noted = new Set<string>();

  /**
   * @param config which display this is
   * @param link the open HID device
   * @param wallClock the time of day in milliseconds since 1970
   * @param now a monotonic clock for the heartbeat distance (default `performance.now`)
   */
  constructor(
    config: TextPanelConfig,
    link: HidLink,
    wallClock: () => number = Date.now,
    now: () => number = () => performance.now(),
  ) {
    super(link, config.portrait);
    this.link = link;
    this.config = config;
    this.wallClock = wallClock;
    this.now = now;
    this.seq = config.seqStart;
    this.capabilities = {
      dimming: true,
      reset: false,
      pixelFormat: "rgba",
      partial: false,
      rectOverheadBytes: REPORT_OVERHEAD_BYTES,
      resendMs: config.resendMs,
    };
  }

  /**
   * Start the display and take over its mode.
   * @returns the size of the panel in portrait
   * @throws NoAnswerError when the display does not identify itself, RefusedError when it refuses a command
   */
  override initSize(): Promise<DisplaySize> {
    return this.wire.run(async () => {
      const { config } = this;
      if (config.discardStaleAnswers) await this.discardStaleAnswers();
      if (config.wake) {
        await this.command(config.wake.name, config.wake.body, { ignoreAnswer: true });
        await pause(config.wake.pauseMs);
      }
      // Thermaltake's `conn` identifies the panel; the Cooler Master is only greeted by `realtimeDisplay`.
      if (config.protocol !== "coolerMaster") {
        const conn = await this.command("POST conn 1", undefined, { requireAnswer: true });
        this.showing = showsRealtimeDisplay(conn);
      }
      const { heartbeat } = config;
      if (heartbeat) {
        await this.sendHeartbeat(heartbeat);
      }
      if (config.toleratesAlreadyShowing) {
        await this.command("POST realtimeDisplay 1", '{"enable":true}', { tolerateAlreadyShowing: true });
      } else {
        await this.command("POST realtimeDisplay 1", '{"enable":true}', {});
      }
      if (config.pauseAfterStartMs) await pause(config.pauseAfterStartMs);
      return this.getPortraitSize();
    });
  }

  /**
   * Remember the orientation: the pictures are turned here.
   * @param orientation the target orientation
   * @returns resolves once the pictures before it are sent
   */
  setOrientation(orientation: Orientation): Promise<void> {
    return this.wire.run(async () => this.turnTo(orientation));
  }

  /**
   * Set the brightness; a command where the display takes it, darker pixels everywhere else.
   * @param level the brightness in percent
   * @returns resolves once the display is dimmed
   */
  setBrightness(level: number): Promise<void> {
    checkBrightness(level);
    return this.wire.run(async () => {
      if (level === this.brightness) return;
      this.brightness = level;
      if (this.config.brightnessCommand) {
        await this.command("POST brightness 1", JSON.stringify({ value: level }), { requireAnswer: true });
        return;
      }
      if (!this.picture || this.off) return;
      this.slices = this.buildSlices();
      await this.transmit();
    });
  }

  /**
   * Show black: the Cooler Master has no documented way to darken its backlight.
   * @returns resolves once the black picture is sent
   */
  screenOff(): Promise<void> {
    return this.wire.run(async () => {
      if (this.config.protocol === "thermaltake") return;
      if (this.config.protocol === "aigo") {
        // The panel then shows its own screen again.
        await this.command("POST realtimeDisplay 1", '{"enable":false}', { ignoreAnswer: true });
        return;
      }
      this.off = true;
      this.slices = this.buildSlices();
      await this.transmit();
    });
  }

  /**
   * End {@link screenOff}: the next picture shows itself; where the screen was darkened to black, it is sent again.
   * @returns resolves once the picture of before is sent again
   */
  override screenOn(): Promise<void> {
    return this.wire.run(async () => {
      if (!this.off) return;
      this.off = false;
      if (this.picture) {
        this.slices = this.buildSlices();
        await this.transmit();
      }
    });
  }

  /**
   * Send the last picture again, so that the panel does not fall back to its own screen, or the heartbeat that keeps
   * AIGO's link.
   * @returns resolves once it is sent
   */
  resend(): Promise<void> {
    return this.wire.run(async () => {
      const { heartbeat } = this.config;
      if (heartbeat) {
        await this.sendHeartbeat(heartbeat);
        return;
      }
      if (this.slices) await this.showAgain();
    });
  }

  /**
   * Send a picture.
   * @param pixels the pixels, RGBA
   * @param rect always the whole picture
   * @returns the bytes sent
   */
  protected async sendRect(pixels: Uint8Array, rect: PictureRect): Promise<number> {
    if (rect.width !== this.frame.width || rect.height !== this.frame.height) {
      throw new Error("The display only takes whole pictures.");
    }
    const { config } = this;
    const { heartbeat } = config;
    if (heartbeat && this.now() - this.lastHeartbeat >= heartbeat.afterMs) {
      await this.sendHeartbeat(heartbeat);
    }
    this.picture = { pixels, size: { width: rect.width, height: rect.height }, turns: this.turns() };
    this.slices = this.buildSlices();
    await this.transmit();
    return this.slices.length * config.reportBytes;
  }

  /**
   * The counter byte of a picture header, 0 to 59, one per picture.
   * @returns the counter of this picture
   */
  private nextCounter(): number {
    const counter = this.counter;
    this.counter = (this.counter + 1) % 60;
    return counter;
  }

  /** Send the picture that is on the panel again: the same JPEG, with a fresh counter in the slice headers. */
  private async showAgain(): Promise<void> {
    this.slices = pictureReports(this.config, this.jpeg!, this.nextCounter());
    await this.transmit();
  }

  /**
   * The reports of what the panel is to show now: the last picture darkened and turned, black while the screen is off.
   * @returns the reports, one per slice
   */
  private buildSlices(): Uint8Array[] {
    this.jpeg = jpegWithinLimit(this.encode(), this.turned(), this.config.maxJpegBytes);
    return pictureReports(this.config, this.jpeg, this.nextCounter());
  }

  /**
   * The picture the panel is to show now, as pixels.
   * @returns RGBA of the size of the current orientation
   */
  private encode(): Uint8Array {
    const { pixels, size, turns } = this.picture ?? { pixels: null, size: this.frame, turns: this.turns() };
    if (this.off || !pixels) return new Uint8Array(size.width * size.height * 4);
    // The Thermaltake dims its backlight itself; where not, the pixels are darkened (like `lcdTrofeo.ts`).
    const dimmed = this.config.brightnessCommand ? pixels : dimPixels(pixels, this.brightness);
    return turnPixels(dimmed, size, 4, turns);
  }

  /**
   * The size the picture is encoded in.
   * @returns turned for the landscape orientation, as it is for the portrait one
   */
  private turned(): DisplaySize {
    const { size, turns } = this.picture ?? { size: this.frame, turns: this.turns() };
    return turns % 2 === 0 ? size : { width: size.height, height: size.width };
  }

  /** Send the reports of a picture, each one report. */
  private async transmit(): Promise<void> {
    const reportId = this.config.writeReportIds.picture;
    for (const report of this.slices!) await this.wire.write(report, reportId === undefined ? 0 : reportId);
    await pause(FRAME_PAUSE_MS);
  }

  /**
   * The heartbeat that keeps AIGO's link, pictures or not.
   * @param heartbeat which command and body the display takes
   */
  private async sendHeartbeat(heartbeat: NonNullable<TextPanelConfig["heartbeat"]>): Promise<void> {
    await this.command(heartbeat.name, heartbeat.body, { ignoreAnswer: true });
    this.lastHeartbeat = this.now();
  }

  /**
   * Throw away what the display sent before: answers to commands of an earlier connection (AIGO, after waking it up).
   */
  private async discardStaleAnswers(): Promise<void> {
    for (let i = 0; i < DISCARD_REPORTS; i++) {
      if ((await this.link.read(DISCARD_PAUSE_MS)) === null) break;
    }
  }

  /**
   * Send one command and wait for its answer as far as the display is known to give one.
   * @param name the command's first line
   * @param body its JSON body, undefined for none
   * @param options how its answer is judged
   * @returns the text of the answer that counted, empty without one
   */
  private async command(name: string, body: string | undefined, options: CommandOptions): Promise<string> {
    const { config } = this;
    const seq = this.seq;
    if (config.seqSteps) this.seq++;
    await this.wire.write(
      commandReport(config, commandText(config, name, body, seq, this.wallClock())),
      config.writeReportIds.command === undefined ? 0 : config.writeReportIds.command,
    );
    if (options.ignoreAnswer) return "";
    let excerpt = "";
    for (let read = 0; read < REPLIES_PER_COMMAND; read++) {
      const report = await this.link.read(REPLY_WAIT_MS);
      if (report === null) break;
      const framed = unframeReport(report, REPLY_TEXT_MAX);
      if (!framed) continue;
      excerpt = this.excerpt(framed.text);
      if (framed.lengthWrong || framed.sumWrong) {
        this.note("the answer broke the frame rules of its protocol; it was read anyway");
      }
      const reply = parseReply(framed.text, seq);
      if (reply === null) continue;
      if (reply) return framed.text;
      // A screen that shows the pictures already may refuse `realtimeDisplay` again (AIGO).
      if (options.tolerateAlreadyShowing && this.showing) return "";
      throw new RefusedError(excerpt);
    }
    if (options.requireAnswer) throw new NoAnswerError(excerpt);
    // A screen that shows the pictures already may answer `realtimeDisplay` not at all (AIGO).
    if (options.tolerateAlreadyShowing && !this.showing) throw new NoAnswerError(excerpt);
    return "";
  }

  /**
   * The start of an answer for the log: only its status line, never the body with its serial number.
   * @param text the answer's text
   * @returns the excerpt
   */
  private excerpt(text: string): string {
    return replyExcerpt(this.config.protocol, new TextEncoder().encode(text));
  }

  /**
   * Accept something unexpected, once per kind, for the log.
   * @param note what was accepted
   */
  private note(note: string): void {
    if (this.noted.has(note)) return;
    this.noted.add(note);
    this.notes.push(note);
  }

  /**
   * The turns into the picture of the panel.
   * @returns the clockwise quarter turns for the current orientation
   */
  private turns(): QuarterTurns {
    return TURNS_LANDSCAPE_PANEL[this.orientation];
  }
}
