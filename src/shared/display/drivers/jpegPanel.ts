/**
 * What the drivers of the panels that take whole JPEG pictures share: the last picture is remembered in the orientation it
 * was drawn in, darkened where the backlight cannot be set, turned into the picture of the panel, sent as a black picture
 * while the screen is off and sent again when nothing changes (`resendMs`). What differs between the panels is how a JPEG
 * becomes reports and which report ID they take. The Trofeo keeps its own handling, because its greeting and its variant
 * are not shared with any other panel.
 */

import type { DisplaySize, Orientation, PanelCapabilities } from "../panelDriver";
import type { SerialWriter } from "../panelDriver";
import { jpegWithinLimit } from "../usb/jpeg";
import { checkBrightness, PanelBase, type PictureRect } from "./panelBase";
import { pause } from "./panelTransactions";
import { dimPixels, TURNS_LANDSCAPE_PANEL, turnPixels, type QuarterTurns } from "./pixels";

/** What such a panel takes, beside its size. */
export interface JpegPanelOptions {
  /** The brightness is a command of the display; where not, the pixels are darkened. */
  readonly brightnessCommand?: (level: number) => Promise<void>;
  /** Done before a picture, for example the heartbeat that keeps a link. */
  readonly beforePicture?: () => Promise<void>;
  /** The biggest JPEG the panel takes. */
  readonly maxJpegBytes: number;
  /** The bytes of one picture report, without a report ID. */
  readonly reportBytes: number;
  /** The parts of a picture report that are not pixels, for the cost of the diff. */
  readonly overheadBytes: number;
  /** How long after the last transfer the picture goes out again, so that the panel does not fall back. */
  readonly resendMs: number;
  /** The panel is round: the corners of a card are cut off. */
  readonly round?: true;
}

/** The last picture in the orientation it was drawn in. */
interface JpegPicture {
  readonly pixels: Uint8Array;
  readonly size: DisplaySize;
  readonly turns: QuarterTurns;
}

/** The pause after a picture. */
export const FRAME_PAUSE_MS = 1;

/** The part of the drivers of the JPEG panels. */
export abstract class JpegPanel extends PanelBase {
  readonly capabilities: PanelCapabilities;
  protected readonly options: JpegPanelOptions;
  private brightness = 100;
  private off = false;
  /** The last picture in the orientation it was drawn in. */
  private picture: JpegPicture | null = null;
  /** The JPEG that is on the panel; the repeat sends it again. */
  protected jpeg: Uint8Array | null = null;
  /** The reports of what is on the panel, for the count of the bytes sent. */
  private reports: Uint8Array[] = [];

  /**
   * @param port the open connection
   * @param size the panel in portrait
   * @param options what the panel takes
   */
  constructor(port: SerialWriter, size: DisplaySize, options: JpegPanelOptions) {
    super(port, size);
    this.options = options;
    this.capabilities = {
      dimming: true,
      reset: false,
      pixelFormat: "rgba",
      partial: false,
      rectOverheadBytes: options.overheadBytes,
      resendMs: options.resendMs,
      ...(options.round ? { round: true as const } : {}),
    };
  }

  /**
   * Remember the orientation: the pictures are turned here.
   * @param orientation the target orientation
   * @returns resolves once the pictures before it are sent
   */
  override setOrientation(orientation: Orientation): Promise<void> {
    return this.wire.run(async () => this.turnTo(orientation));
  }

  /**
   * Set the brightness; a command where the display takes it, darker pixels everywhere else.
   * @param level the brightness in percent
   * @returns resolves once the display is dimmed
   */
  override setBrightness(level: number): Promise<void> {
    checkBrightness(level);
    return this.wire.run(async () => {
      if (level === this.brightness) return;
      this.brightness = level;
      if (this.options.brightnessCommand) {
        await this.options.brightnessCommand(level);
        return;
      }
      if (!this.picture || this.off) return;
      await this.show();
    });
  }

  /**
   * Show black: the panel has no known command for off, and falls back to its own screen by itself afterwards.
   * @returns resolves once the black picture is sent
   */
  override screenOff(): Promise<void> {
    return this.wire.run(async () => this.showOff());
  }

  /**
   * End {@link screenOff}: the next picture shows itself; where the screen was darkened to black, it is sent again.
   * @returns resolves once the picture of before is sent again
   */
  override screenOn(): Promise<void> {
    return this.wire.run(async () => {
      if (!this.off) return;
      this.off = false;
      if (this.picture) await this.show();
    });
  }

  /**
   * Send the last picture again, so that the panel does not fall back to its own screen.
   * @returns resolves once it is sent
   */
  resend(): Promise<void> {
    return this.wire.run(async () => this.resendNow());
  }

  /**
   * Send a picture.
   * @param pixels the pixels, RGBA
   * @param rect always the whole picture
   * @returns the bytes sent
   */
  protected override async sendRect(pixels: Uint8Array, rect: PictureRect): Promise<number> {
    if (rect.width !== this.frame.width || rect.height !== this.frame.height) {
      throw new Error("The display only takes whole pictures.");
    }
    await this.options.beforePicture?.();
    this.picture = { pixels, size: { width: rect.width, height: rect.height }, turns: this.turns() };
    await this.show();
    return this.reports.length * this.options.reportBytes;
  }

  /**
   * The turns into the picture of the panel.
   * @returns the clockwise quarter turns for the current orientation
   */
  protected turns(): QuarterTurns {
    return TURNS_LANDSCAPE_PANEL[this.orientation];
  }

  /**
   * Send the reports of a picture, each one report.
   * @param reports the reports, one per slice
   * @param reportId the HID report's ID, where the display numbers its reports
   */
  protected async sendReports(reports: readonly Uint8Array[], reportId?: number): Promise<void> {
    for (const report of reports) await this.wire.write(report, reportId ?? 0);
    await pause(FRAME_PAUSE_MS);
  }

  /** Turn the screen off with a black picture; a panel with another way overrides `screenOff`. */
  protected async showOff(): Promise<void> {
    this.off = true;
    await this.show();
  }

  /**
   * The repeat when nothing was sent for a while: the picture that is on the panel again, or whatever keeps it there.
   * Nothing before the first picture.
   */
  protected async resendNow(): Promise<void> {
    if (this.jpeg) this.reports = await this.showAgain();
  }

  /** Send what the panel is to show now: the last picture darkened and turned, black while the screen is off. */
  protected async show(): Promise<void> {
    this.jpeg = jpegWithinLimit(this.encode(), this.turned(), this.options.maxJpegBytes);
    this.reports = await this.showAgain();
  }

  /**
   * Build the reports of the JPEG that is on the panel and send them.
   * @returns the reports, one per slice
   */
  protected abstract showAgain(): Promise<Uint8Array[]>;

  /**
   * The picture the panel is to show now, as pixels.
   * @returns RGBA of the size of the current orientation
   */
  private encode(): Uint8Array {
    const { pixels, size, turns } = this.picture ?? { pixels: null, size: this.frame, turns: this.turns() };
    if (this.off || !pixels) return new Uint8Array(size.width * size.height * 4);
    // A display that dims its backlight itself takes the picture as it is; where not, the pixels are darkened.
    const dimmed = this.options.brightnessCommand === undefined ? dimPixels(pixels, this.brightness) : pixels;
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
}
