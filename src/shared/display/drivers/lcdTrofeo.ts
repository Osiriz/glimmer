/**
 * The driver of the Thermalright Trofeo Vision 6.86" (USB `0416:5302`, HID, `usb/trofeo.ts`). Not tried on the real panel.
 *
 * Other displays use the same IDs, and at least one restarts when it is greeted. Therefore the greeting is careful: without
 * an earlier success the driver first listens, at most three blocks are sent per connect, and after a failed first
 * handshake the {@link HandshakeGate} lets nothing more be sent until the user acts or the app restarts.
 *
 * The panel has no known brightness command: the pixels are darkened. It may go blank without new pictures, so the last one
 * is sent again when nothing changes (`resendMs`).
 */

import { replyExcerpt } from "../../diagnostics/replyExcerpt";
import type { HandshakeGate } from "../handshakeGate";
import type { DisplaySize, Orientation, PanelCapabilities } from "../panelDriver";
import { FatalSerialError, NoAnswerError, UnrecognisedDisplayError } from "../serialErrors";
import { jpegWithinLimit } from "../usb/jpeg";
import {
  framePacket,
  hasTrofeoMagic,
  initBlock,
  parseReply,
  TROFEO_BLOCK_BYTES,
  TROFEO_HEADER_BYTES,
  TROFEO_KEY,
  TROFEO_PANEL_CODE,
  type TrofeoReply,
} from "../usb/trofeo";
import type { UsbLink } from "../usb/usbBulkLink";
import { checkBrightness, PanelBase, type PictureRect } from "./panelBase";
import { pause } from "./panelTransactions";
import { dimPixels, TURNS_LANDSCAPE_PANEL, turnPixels, type QuarterTurns } from "./pixels";

/** A connection to a HID display: after `closed` nothing may be sent. */
export interface HidLink extends UsbLink {
  readonly closed: boolean;
}

/** How long the panel is listened to before it is greeted for the first time. */
export const TROFEO_LISTEN_MS = 3000;
/** The greetings of one connect, how long each waits, and how many replies it reads. */
export const TROFEO_ATTEMPTS = 3;
export const TROFEO_REPLY_MS = 5000;
const REPLIES_PER_ATTEMPT = 8;
/** The wait after a read that failed before its time was up. */
const READ_RETRY_MS = 100;
/** How long the picture stays before it is sent again. */
export const TROFEO_RESEND_MS = 500;
/** The pause after a picture. */
const FRAME_PAUSE_MS = 1;
/** No limit of the firmware is known; this is far above what a picture of this size needs. */
const MAX_PICTURE_BYTES = 650_000;

/** The last picture in the orientation it was drawn in. */
interface Picture {
  readonly pixels: Uint8Array;
  readonly size: DisplaySize;
  readonly turns: QuarterTurns;
}

/** The driver of the Trofeo Vision. */
export class LcdTrofeo extends PanelBase {
  readonly capabilities: PanelCapabilities = {
    dimming: true,
    reset: false,
    pixelFormat: "rgba",
    partial: false,
    rectOverheadBytes: TROFEO_HEADER_BYTES,
    resendMs: TROFEO_RESEND_MS,
  };
  private readonly link: HidLink;
  private readonly gate: HandshakeGate;
  private variant = 1;
  private brightness = 100;
  private off = false;
  private picture: Picture | null = null;
  /** What is on the panel: the repeat sends exactly this. */
  private packet: Uint8Array | null = null;

  /**
   * @param link the open HID device
   * @param gate remembers failed handshakes for as long as the app runs
   */
  constructor(link: HidLink, gate: HandshakeGate) {
    super(link, { width: 480, height: 1280 });
    this.link = link;
    this.gate = gate;
  }

  /**
   * Greet the panel.
   * @returns the size of the panel in portrait
   * @throws UnrecognisedDisplayError when it never identified itself as this panel, NoAnswerError when it did before,
   *   FatalSerialError when the connection was closed meanwhile
   */
  override initSize(): Promise<DisplaySize> {
    return this.wire.run(async () => {
      await this.handshake();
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
   * Darken the picture; the backlight cannot be set.
   * @param level the brightness in percent
   * @returns resolves once the darkened picture is sent
   */
  setBrightness(level: number): Promise<void> {
    checkBrightness(level);
    return this.wire.run(async () => {
      if (level === this.brightness) return;
      this.brightness = level;
      if (!this.picture || this.off) return;
      const packet = this.encode();
      if (this.packet && samePacket(packet, this.packet)) return;
      this.packet = packet;
      await this.transmit();
    });
  }

  /**
   * Show black: the panel has no known command for off.
   * @returns resolves once the black picture is sent
   */
  screenOff(): Promise<void> {
    return this.wire.run(async () => {
      this.off = true;
      this.packet = this.encode();
      await this.transmit();
    });
  }

  /**
   * End {@link screenOff}.
   * @returns resolves once the picture of before is sent again
   */
  override screenOn(): Promise<void> {
    return this.wire.run(async () => {
      if (!this.off) return;
      this.off = false;
      this.packet = this.picture ? this.encode() : null;
      if (this.packet) await this.transmit();
    });
  }

  /**
   * Send the last picture again, so that the panel does not go blank.
   * @returns resolves once it is sent
   */
  resend(): Promise<void> {
    return this.wire.run(async () => {
      if (this.packet) await this.transmit();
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
    this.picture = { pixels, size: { width: rect.width, height: rect.height }, turns: this.turns() };
    this.packet = this.encode();
    await this.transmit();
    return this.packet.length;
  }

  /**
   * The turns into the picture of the panel; variant 2 is built one quarter turn further.
   * @returns the clockwise quarter turns for the current orientation
   */
  private turns(): QuarterTurns {
    return ((TURNS_LANDSCAPE_PANEL[this.orientation] + (this.variant === 2 ? 1 : 0)) % 4) as QuarterTurns;
  }

  /**
   * Make the packet of what the panel is to show now.
   * @returns the last picture darkened and turned, black while the screen is off
   */
  private encode(): Uint8Array {
    const { pixels, size, turns } = this.picture ?? { pixels: null, size: this.frame, turns: this.turns() };
    const turned = turns % 2 === 0 ? size : { width: size.height, height: size.width };
    const picture =
      this.off || !pixels
        ? new Uint8Array(size.width * size.height * 4)
        : turnPixels(dimPixels(pixels, this.brightness), size, 4, turns);
    return framePacket(jpegWithinLimit(picture, turned, MAX_PICTURE_BYTES));
  }

  /** Send the packet in blocks, each a report of its own. */
  private async transmit(): Promise<void> {
    await this.wire.writeChunks(this.packet!, TROFEO_BLOCK_BYTES);
    await pause(FRAME_PAUSE_MS);
  }

  /** Greet the panel as far as that is safe and take over its variant. */
  private async handshake(): Promise<void> {
    const known = this.gate.hasSucceeded(TROFEO_KEY);
    if (this.gate.isBlocked(TROFEO_KEY)) throw new UnrecognisedDisplayError();
    const heard = { reply: "", sent: false };
    try {
      this.accept(await this.identify(known, heard), heard.reply);
    } catch (error) {
      // Closed on purpose: only a greeting that went out counts as failed.
      if (this.link.closed) {
        if (heard.sent) this.gate.failed(TROFEO_KEY);
        throw closedError();
      }
      // Without effect after an earlier success.
      this.gate.failed(TROFEO_KEY);
      if (!known) throw new UnrecognisedDisplayError(heard.reply);
      throw error;
    }
    this.gate.succeeded(TROFEO_KEY);
  }

  /**
   * Wait for the panel to name itself: first by itself, then asked.
   * @param known whether a handshake succeeded before, then the listening is skipped
   * @param heard what was sent and received, for the gate and the log
   * @param heard.reply the start of the last report
   * @param heard.sent whether a greeting went out
   * @returns the reply, null when there was none
   */
  private async identify(
    known: boolean,
    heard: { reply: string; sent: boolean },
  ): Promise<TrofeoReply | null> {
    if (!known) {
      // Magic bytes without a full reply count too: nothing may be sent to a panel that is not this one.
      const own = await this.listen(TROFEO_LISTEN_MS, Infinity, heard, hasTrofeoMagic);
      // Anything with the magic bytes ends it: without a full reply it is another panel, and nothing is sent.
      if (own) return parseReply(own);
    }
    for (let attempt = 0; attempt < TROFEO_ATTEMPTS; attempt++) {
      this.checkOpen();
      heard.sent = true;
      // Noted before it goes out: a page that dies while the greeting is out must not greet again. A success takes it back.
      if (!known) this.gate.failed(TROFEO_KEY);
      await this.wire.write(initBlock());
      // Without an earlier success, magic bytes without a full reply end it as while listening: it is another panel.
      const answer = await this.listen(
        TROFEO_REPLY_MS,
        REPLIES_PER_ATTEMPT,
        heard,
        (report) => Boolean(parseReply(report)) || (!known && hasTrofeoMagic(report)),
      );
      if (answer) return parseReply(answer);
    }
    return null;
  }

  /**
   * Read reports until one is wanted, the time is up or enough have come.
   * @param ms the longest wait
   * @param reports the most reports
   * @param heard gets the start of each report
   * @param heard.reply the start of the last one
   * @param wanted which report ends the wait
   * @returns that report, null without one
   */
  private async listen(
    ms: number,
    reports: number,
    heard: { reply: string },
    wanted: (report: Uint8Array) => boolean,
  ): Promise<Uint8Array | null> {
    const end = performance.now() + ms;
    for (let count = 0; count < reports;) {
      this.checkOpen();
      const left = end - performance.now();
      if (left <= 0) break;
      const report = await this.link.read(left);
      if (!report) {
        await pause(Math.max(0, Math.min(READ_RETRY_MS, end - performance.now())));
        continue;
      }
      count++;
      heard.reply = replyExcerpt("trofeo", report);
      if (wanted(report)) return report;
    }
    return null;
  }

  /**
   * Take the reply of the panel.
   * @param reply what it said, null when nothing
   * @param excerpt the start of the last report, for the log
   * @throws NoAnswerError unless it is this panel
   */
  private accept(reply: TrofeoReply | null, excerpt: string): void {
    if (reply?.code !== TROFEO_PANEL_CODE) throw new NoAnswerError(excerpt);
    this.variant = reply.variant;
    if (reply.variant !== 1 && reply.variant !== 2) {
      this.notes.push(`the panel names the unknown variant ${reply.variant}, taken like variant 1`);
    }
  }

  /** @throws FatalSerialError once the connection is closed */
  private checkOpen(): void {
    if (this.link.closed) throw closedError();
  }
}

/** @returns the error of a handshake that was ended by closing the connection */
function closedError(): FatalSerialError {
  return new FatalSerialError(new Error("The display was closed during the handshake."));
}

/**
 * Compare two packets.
 * @param a one
 * @param b the other
 * @returns whether they hold the same bytes
 */
function samePacket(a: Uint8Array, b: Uint8Array): boolean {
  // Packets of different lengths already differ in the header, which names the length of the JPEG.
  return a.every((byte, index) => byte === b[index]);
}
