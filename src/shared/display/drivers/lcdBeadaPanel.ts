// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Leonard Flake

/**
 * The driver of the BeadaPanel displays of NXElec, after the specifications of the manufacturer (`usb/beadaPanel.ts`).
 * They do not tell everything. What owners and other programs found out:
 *
 * - The panel takes pictures only after it was asked for its data and its stream was reset
 *   (https://github.com/unawakened1986/beadapanel-python, MIT).
 * - It may stop listening while it holds an answer nobody has read, so everything that waits is read first
 *   (https://github.com/emaspa/InfoPanel-linux/issues/14).
 * - The size it names is the one for `video/x-raw`, on every model
 *   (the manufacturer in https://github.com/habibrehmansg/infopanel/issues/67).
 *
 * The pictures follow each other without a header: after a picture that was cut off, the stream has to start again.
 */

import { Orientation, type DisplaySize, type PanelCapabilities } from "../panelDriver";
import { FatalSerialError, NoAnswerError } from "../serialErrors";
import { replyExcerpt } from "../../diagnostics/replyExcerpt";
import {
  parsePanelInfo,
  STATUS_ENDPOINT,
  statusMessage,
  StatusType,
  streamFormat,
  streamTag,
  TAG_BYTES,
  TagType,
  type PanelInfo,
} from "../usb/beadaPanel";
import type { UsbChannels, UsbLink } from "../usb/usbBulkLink";
import { checkBrightness, PanelBase, type PictureRect } from "./panelBase";
import { pause } from "./panelTransactions";
import { TURNS_LANDSCAPE_PANEL, turnPixels, type QuarterTurns } from "./pixels";

/** How often the panel is asked for its data, and how long each try waits for the answer. */
const INFO_ATTEMPTS = 3;
export const INFO_WAIT_MS = 1000;
/** How long a packet that waits already may take, and how many are thrown away at most. */
const STALE_WAIT_MS = 50;
const STALE_READS = 4;
/** The time the panel needs after a reset of the stream. */
export const STREAM_RESET_MS = 1000;
/** Below this value the panels with version 1 of Panel-Link stay dark (InfoPanel never sends less). */
const LEGACY_MIN_BACKLIGHT = 25;

/** What is assumed until the panel has answered: the most common model. */
const UNKNOWN: PanelInfo = { native: { width: 800, height: 480 }, legacy: false, maxBrightness: 100 };

/** The clockwise quarter turns into the picture of a panel that names a portrait or square size. */
const TURNS_PORTRAIT_PANEL: Readonly<Record<Orientation, QuarterTurns>> = {
  [Orientation.PORTRAIT]: 0,
  [Orientation.REVERSE_PORTRAIT]: 2,
  [Orientation.LANDSCAPE]: 3,
  [Orientation.REVERSE_LANDSCAPE]: 1,
};

/** The driver of the BeadaPanel displays. */
export class LcdBeadaPanel extends PanelBase {
  readonly capabilities: PanelCapabilities = {
    dimming: true,
    reset: false,
    pixelFormat: "rgb565",
    partial: false,
    rectOverheadBytes: 0,
  };
  private readonly link: UsbChannels;
  private info = UNKNOWN;
  /** Whether the start of the stream was sent. */
  private streaming = false;
  /** Whether the panel may still wait for the rest of something. */
  private cutOff = false;

  /** @param link the open USB device */
  constructor(link: UsbChannels) {
    super(link, portraitOf(UNKNOWN.native));
    this.link = link;
  }

  /**
   * Ask the panel for its size and make it ready for pictures.
   * @returns the size of the panel in portrait
   * @throws NoAnswerError when it does not answer, FatalSerialError when its firmware is too old for the question
   */
  override initSize(): Promise<DisplaySize> {
    return this.wire.run(async () => {
      const status = this.status();
      await this.discardStale(status);
      this.info = await this.askInfo(status);
      this.takeSize(portraitOf(this.info.native));
      await this.discardStale(status);
      await this.resetStream();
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
   * Set the backlight.
   * @param level the brightness in percent
   * @returns resolves once the command is sent
   */
  setBrightness(level: number): Promise<void> {
    checkBrightness(level);
    return this.wire.run(() => this.sendBacklight(level));
  }

  /**
   * Turn the backlight off and end the stream: a panel that is left in the middle of one may hang after the next start of
   * the computer. The next picture starts a new one.
   * @returns resolves once both are sent
   */
  screenOff(): Promise<void> {
    return this.wire.run(async () => {
      await this.sendBacklight(0);
      if (!this.streaming || this.cutOff) return;
      this.streaming = false;
      await this.wire.write(streamTag(this.info.legacy ? TagType.LEGACY_END : TagType.END));
    });
  }

  /**
   * Send a picture.
   * @param pixels the pixels, RGB565
   * @param rect always the whole picture
   * @returns the bytes sent
   */
  protected async sendRect(pixels: Uint8Array, rect: PictureRect): Promise<number> {
    if (rect.width !== this.frame.width || rect.height !== this.frame.height) {
      throw new Error("The display only takes whole pictures.");
    }
    const { native, legacy } = this.info;
    const turns = native.width > native.height ? TURNS_LANDSCAPE_PANEL : TURNS_PORTRAIT_PANEL;
    const picture = turnPixels(pixels, rect, 2, turns[this.orientation]);
    if (this.cutOff) await this.resetStream();
    const starting = !this.streaming;
    this.cutOff = true;
    if (starting) {
      await this.wire.write(streamTag(legacy ? TagType.LEGACY_START : TagType.START, streamFormat(native)));
      this.streaming = true;
    }
    await this.wire.write(picture);
    this.cutOff = false;
    return picture.length + (starting ? TAG_BYTES : 0);
  }

  /**
   * The connection for questions and settings.
   * @returns the connection
   * @throws FatalSerialError when the panel has none
   */
  private status(): UsbLink {
    const status = this.link.channel(STATUS_ENDPOINT);
    if (!status) throw new FatalSerialError(new Error("The BeadaPanel needs firmware 5.00 or later."));
    return status;
  }

  /**
   * Read what the panel still holds: answers nobody waited for, and what newer firmware sends without being asked.
   * @param status the connection for questions
   */
  private async discardStale(status: UsbLink): Promise<void> {
    for (const channel of [status, this.link]) {
      for (let i = 0; i < STALE_READS; i++) if ((await channel.read(STALE_WAIT_MS)) === null) break;
    }
  }

  /**
   * Ask the panel for its data.
   * @param status the connection for questions
   * @returns its answer
   * @throws NoAnswerError when there is none
   */
  private async askInfo(status: UsbLink): Promise<PanelInfo> {
    let reply = "";
    for (let attempt = 0; attempt < INFO_ATTEMPTS; attempt++) {
      await status.write(statusMessage(StatusType.GET_PANEL_INFO));
      for (let i = 0; i < STALE_READS; i++) {
        const packet = await status.read(INFO_WAIT_MS);
        if (packet === null) break;
        const info = parsePanelInfo(packet);
        if (info) return info;
        reply = replyExcerpt("beadaPanel", packet);
      }
    }
    throw new NoAnswerError(reply);
  }

  /** Let the panel forget what it was receiving. */
  private async resetStream(): Promise<void> {
    await this.status().write(statusMessage(StatusType.PANELLINK_RESET));
    await pause(STREAM_RESET_MS);
    this.streaming = false;
    this.cutOff = false;
  }

  /**
   * Send the backlight.
   * @param level the brightness in percent
   */
  private async sendBacklight(level: number): Promise<void> {
    const { legacy, maxBrightness } = this.info;
    const value = Math.round((level * maxBrightness) / 100);
    const lowest = legacy && level > 0 ? LEGACY_MIN_BACKLIGHT : 0;
    await this.status().write(statusMessage(StatusType.SET_BACKLIGHT, [Math.max(value, lowest)]));
  }
}

/**
 * The size of a panel the way the app counts it.
 * @param native the picture it takes
 * @returns the size in portrait
 */
function portraitOf(native: DisplaySize): DisplaySize {
  const { width, height } = native;
  return { width: Math.min(width, height), height: Math.max(width, height) };
}
