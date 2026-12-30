/**
 * The driver of the three HID displays that share one text protocol (Thermaltake 6" `264a:2347`, Cooler Master Core LCD 6"
 * `2516:023a`, AIGO Xingcanchen `1d6b:0103`); what differs stands in `usb/textPanels.ts`. Not tried on the real panels.
 *
 * The pictures are a baseline JPEG in slices of 1000 bytes, one report each; what a card that does not change, a dimmed
 * backlight and a black screen do is shared with `jpegPanel.ts`. AIGO keeps its link with a heartbeat — and a heartbeat
 * also goes out before a picture when enough time has passed, pictures or not. The heartbeat distance is measured with a
 * monotonic clock. Only the Thermaltake takes a brightness command; the pixels are darkened where the backlight cannot be
 * set.
 *
 * A failed start is a normal connection error with the usual retries: unlike the Trofeo, these displays share their IDs
 * with no device that a greeting could restart, and the Cooler Master reboots at its own pace when it starts.
 */

import { replyExcerpt } from "../../diagnostics/replyExcerpt";
import type { DisplaySize } from "../panelDriver";
import { NoAnswerError, RefusedError } from "../serialErrors";
import {
  commandReport,
  commandText,
  parseReply,
  pictureReports,
  REPLY_TEXT_MAX,
  showsRealtimeDisplay,
  SLICE_BYTES,
  unframeReport,
  type TextPanelConfig,
} from "../usb/textPanels";
import type { HidLink } from "./lcdTrofeo";
import { JpegPanel, type JpegPanelOptions } from "./jpegPanel";
import { pause } from "./panelTransactions";

/** How long a command waits for its answer, and how many reports are read in that time. */
export const REPLY_WAIT_MS = 3000;
export const REPLIES_PER_COMMAND = 8;
/** How long old answers are thrown away, one report at a time (AIGO, after waking it up). */
export const DISCARD_PAUSE_MS = 10;
export const DISCARD_REPORTS = 16;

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
export class LcdTextPanel extends JpegPanel {
  private readonly link: HidLink;
  private readonly config: TextPanelConfig;
  private readonly wallClock: () => number;
  /** The monotonic clock, for the distance between two heartbeats. */
  private readonly now: () => number;
  private seq: number;
  private counter = 0;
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
    super(link, config.portrait, {
      ...(config.brightnessCommand ? { brightnessCommand: (level) => this.setBrightnessCommand(level) } : {}),
      beforePicture: () => this.heartbeatIfDue(),
      maxJpegBytes: config.maxJpegBytes,
      reportBytes: config.reportBytes,
      overheadBytes: config.reportBytes - SLICE_BYTES,
      resendMs: config.resendMs,
    } satisfies JpegPanelOptions);
    this.link = link;
    this.config = config;
    this.wallClock = wallClock;
    this.now = now;
    this.seq = config.seqStart;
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
   * Set the brightness as a command (Thermaltake); the base class darkens the pixels where not.
   * @param level the brightness in percent
   * @throws RefusedError when the display refuses the command
   */
  private async setBrightnessCommand(level: number): Promise<void> {
    await this.command("POST brightness 1", JSON.stringify({ value: level }), { requireAnswer: true });
  }

  /**
   * Show black: the Thermaltake has no way to darken its backlight and falls back by itself, the AIGO is told to show its
   * own screen again, the Cooler Master gets a black picture.
   * @returns resolves once what the display takes is sent
   */
  override screenOff(): Promise<void> {
    return this.wire.run(async () => {
      if (this.config.protocol === "thermaltake") return;
      if (this.config.protocol === "aigo") {
        // The panel then shows its own screen again.
        await this.command("POST realtimeDisplay 1", '{"enable":false}', { ignoreAnswer: true });
        return;
      }
      await this.showOff();
    });
  }

  /**
   * Send the last picture again, or the heartbeat that keeps AIGO's link.
   * @returns resolves once it is sent
   */
  protected override async resendNow(): Promise<void> {
    const { heartbeat } = this.config;
    if (heartbeat) {
      await this.sendHeartbeat(heartbeat);
      return;
    }
    await super.resendNow();
  }

  /**
   * Build the reports of the picture that is on the panel, with a fresh counter in the slice headers, and send them.
   * @returns the reports, one per slice
   */
  protected async showAgain(): Promise<Uint8Array[]> {
    const reports = pictureReports(this.config, this.jpeg!, this.nextCounter());
    await this.sendReports(reports, this.config.writeReportIds.picture);
    return reports;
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

  /**
   * The heartbeat that keeps AIGO's link, when enough time has passed since the last one.
   * @returns resolves once it is sent, at once when it is not due
   */
  private async heartbeatIfDue(): Promise<void> {
    const { heartbeat } = this.config;
    if (heartbeat && this.now() - this.lastHeartbeat >= heartbeat.afterMs)
      await this.sendHeartbeat(heartbeat);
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
}
